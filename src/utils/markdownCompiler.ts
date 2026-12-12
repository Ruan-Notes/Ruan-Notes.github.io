import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import {
  HeadingSlugger,
  preprocessObsidianMarkdown,
  resolveAssetRelativePath,
  slugifyHeading,
} from './vaultLinks';
import { isSafeInlineStyle } from './security';

export type CompiledBlock =
  | {
      id: string;
      kind: 'html';
      html: string;
    }
  | {
      id: string;
      kind: 'mermaid';
      code: string;
    }
  | {
      id: string;
      kind: 'figure';
      src: string;
      alt: string;
    };

export interface CompiledSection {
  id: string;
  blocks: CompiledBlock[];
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeKatex, {
    strict: false,
    throwOnError: false,
    trust: false,
    maxExpand: 500,
    maxSize: 50,
  });

const htmlSerializer = unified().use(rehypeStringify);

function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isSafeExternalHref(rawHref: string): boolean {
  const cleaned = rawHref.replace(/[\u0000-\u0020\u007f]+/g, '').trim();
  if (!cleaned) return false;
  if (cleaned.startsWith('/') || cleaned.startsWith('./') || cleaned.startsWith('../')) {
    return !cleaned.startsWith('//');
  }
  const schemeMatch = cleaned.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) return true;
  const scheme = schemeMatch[1].toLowerCase();
  return scheme === 'http' || scheme === 'https' || scheme === 'mailto';
}

function resolveSafeImageSrc(rawSrc: string, currentPath: string): string {
  const cleaned = rawSrc.replace(/[\u0000-\u0020\u007f]+/g, '').trim();
  if (!cleaned) return '';
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(cleaned)) {
    return cleaned;
  }
  const schemeMatch = cleaned.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https' || scheme === 'blob') {
      return cleaned;
    }
    return '';
  }
  const resolved = resolveAssetRelativePath(rawSrc, currentPath);
  return resolved.startsWith('/api/')
    ? resolved
    : `/api/asset?path=${encodeURIComponent(resolved)}`;
}

function extractNodeText(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractNodeText).join('');
  }
  return '';
}

function getClassList(node: HastNode): string[] {
  const cls = node.properties?.className;
  if (Array.isArray(cls)) return cls.map(String);
  if (typeof cls === 'string') return cls.split(/\s+/).filter(Boolean);
  return [];
}

function extractHeadingPlainText(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (node.type === 'element') {
    const tag = node.tagName?.toLowerCase();
    if (tag === 'math' || tag === 'annotation') return '';
    const classes = getClassList(node);
    if (classes.includes('katex') || classes.includes('katex-display')) {
      return '';
    }
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractHeadingPlainText).join('');
  }
  return '';
}

function findTexAnnotation(node: HastNode): string | null {
  if (
    node.type === 'element' &&
    node.tagName?.toLowerCase() === 'annotation' &&
    node.properties?.encoding === 'application/x-tex'
  ) {
    return extractNodeText(node).trim() || null;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findTexAnnotation(child);
      if (found) return found;
    }
  }
  return null;
}

const CALLOUT_LABELS: Record<string, string> = {
  important: 'Important',
  note: 'Note',
  tip: 'Tip',
  hint: 'Hint',
  warning: 'Warning',
  caution: 'Caution',
  danger: 'Warning',
  info: 'Info',
  abstract: 'Summary',
  summary: 'Summary',
  example: 'Example',
  question: 'Question',
};

function normalizeCalloutKind(rawType: string): string {
  const t = rawType.toLowerCase();
  if (t === 'important' || t === 'attention') return 'important';
  if (t === 'warning' || t === 'caution' || t === 'danger') return 'warning';
  if (t === 'tip' || t === 'hint') return 'tip';
  if (t === 'example') return 'example';
  return 'note';
}

function tryTransformCalloutOrCaption(node: HastNode): void {
  const rawChildren = node.children || [];
  const meaningful = rawChildren.filter(
    (c) => !(c.type === 'text' && (!c.value || !c.value.trim()))
  );
  if (meaningful.length === 0) return;

  const first = meaningful[0];
  if (first.type !== 'element' || first.tagName?.toLowerCase() !== 'p' || !first.children?.length) {
    return;
  }

  // Check for figure caption blockquote: single <p> starting with *Figure ...* or Figure ...
  if (meaningful.length === 1) {
    const plain = extractNodeText(first).trim();
    if (/^(?:Figure|Fig\.)\s+\d/i.test(plain)) {
      node.properties = node.properties || {};
      node.properties.className = ['ruan-figure-caption'];
      return;
    }
  }

  // Check for Obsidian callout [!type]
  const pChildren = first.children;
  const firstChild = pChildren[0];
  if (firstChild.type !== 'text' || typeof firstChild.value !== 'string') {
    return;
  }

  const markerMatch = firstChild.value.match(/^\[!([a-zA-Z-]+)\][ \t]*/);
  if (!markerMatch) return;

  const rawType = markerMatch[1];
  const calloutKind = normalizeCalloutKind(rawType);
  const afterMarker = firstChild.value.slice(markerMatch[0].length);

  // Extract first line (title) vs remaining body lines in first <p>
  const titleNodes: HastNode[] = [];
  const bodyFirstPChildren: HastNode[] = [];
  let seenNewline = false;

  const firstParts = afterMarker.split(/\r?\n/);
  if (firstParts[0]) {
    titleNodes.push({ type: 'text', value: firstParts[0] });
  }
  if (firstParts.length > 1) {
    seenNewline = true;
    const rest = firstParts.slice(1).join('\n').replace(/^\s+/, '');
    if (rest) bodyFirstPChildren.push({ type: 'text', value: rest });
  }

  for (let i = 1; i < pChildren.length; i++) {
    const ch = pChildren[i];
    if (seenNewline) {
      bodyFirstPChildren.push(ch);
    } else if (ch.type === 'element' && ch.tagName?.toLowerCase() === 'br') {
      seenNewline = true;
    } else if (ch.type === 'text' && typeof ch.value === 'string' && ch.value.includes('\n')) {
      const idx = ch.value.indexOf('\n');
      const head = ch.value.slice(0, idx);
      const tail = ch.value.slice(idx + 1).replace(/^\s+/, '');
      if (head) titleNodes.push({ type: 'text', value: head });
      if (tail) bodyFirstPChildren.push({ type: 'text', value: tail });
      seenNewline = true;
    } else {
      titleNodes.push(ch);
    }
  }

  if (titleNodes.length === 0) {
    titleNodes.push({
      type: 'text',
      value: CALLOUT_LABELS[rawType.toLowerCase()] || rawType,
    });
  }

  const bodyNodes: HastNode[] = [];
  if (bodyFirstPChildren.length > 0) {
    bodyNodes.push({
      type: 'element',
      tagName: 'p',
      properties: {},
      children: bodyFirstPChildren,
    });
  }
  for (let i = 1; i < meaningful.length; i++) {
    bodyNodes.push(meaningful[i]);
  }

  node.tagName = 'div';
  node.properties = {
    className: ['ruan-callout', `ruan-callout-${calloutKind}`],
  };
  node.children = [
    {
      type: 'element',
      tagName: 'div',
      properties: { className: ['ruan-callout-title'] },
      children: titleNodes,
    },
    ...(bodyNodes.length > 0
      ? [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['ruan-callout-body'] },
            children: bodyNodes,
          },
        ]
      : []),
  ];
}

function decorateHastNode(
  node: HastNode,
  currentPath: string,
  slugger: HeadingSlugger
): void {
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      decorateHastNode(child, currentPath, slugger);
    }
  }

  if (node.type !== 'element' || !node.tagName) return;

  const tag = node.tagName.toLowerCase();
  node.properties = node.properties || {};

  if (/^h[1-6]$/.test(tag)) {
    const id = slugger.next(extractHeadingPlainText(node));
    if (id) {
      node.properties.id = id;
    }
    const existing = getClassList(node);
    node.properties.className = [...existing, 'scroll-mt-20'];
  } else if (tag === 'a') {
    const href = typeof node.properties.href === 'string' ? node.properties.href : '';
    if (href.startsWith('wikilink://')) {
      const rawTarget = safeDecodeURIComponent(href.slice('wikilink://'.length));
      node.properties.href = `#wikilink`;
      node.properties['data-wikilink'] = rawTarget;
      node.properties.className = ['ruan-wikilink'];
    } else if (href.startsWith('#')) {
      const slug = slugifyHeading(href.slice(1));
      node.properties.href = `#${slug}`;
      node.properties['data-anchor'] = slug;
      node.properties.className = ['ruan-anchor'];
    } else if (href && isSafeExternalHref(href)) {
      node.properties.target = '_blank';
      node.properties.rel = 'noopener noreferrer';
      node.properties.className = ['ruan-extlink'];
    } else if (href) {
      delete node.properties.href;
      node.properties.className = ['ruan-extlink'];
    }
  } else if (tag === 'table') {
    node.properties.className = [...getClassList(node), 'ruan-table'];
  } else if (tag === 'img') {
    const rawSrc = typeof node.properties.src === 'string' ? node.properties.src : '';
    const safeSrc = resolveSafeImageSrc(rawSrc, currentPath);
    if (safeSrc) {
      node.properties.src = safeSrc;
    } else {
      delete node.properties.src;
    }
    node.properties.loading = 'lazy';
    node.properties.referrerPolicy = 'no-referrer';
  } else if (tag === 'blockquote') {
    tryTransformCalloutOrCaption(node);
  } else if (tag === 'span' && getClassList(node).includes('katex-display')) {
    const tex = findTexAnnotation(node);
    if (tex) {
      const innerDisplay: HastNode = {
        type: 'element',
        tagName: 'span',
        properties: { ...node.properties },
        children: node.children || [],
      };
      node.properties = { className: ['ruan-math-block'] };
      node.children = [
        innerDisplay,
        {
          type: 'element',
          tagName: 'button',
          properties: {
            type: 'button',
            className: ['ruan-copy-btn'],
            'data-copy-text': tex,
            'aria-label': 'Copy LaTeX formula',
          },
          children: [{ type: 'text', value: 'Copy TeX' }],
        },
      ];
    }
  } else if (tag === 'pre') {
    const codeText = extractNodeText(node).replace(/\n$/, '');
    if (codeText) {
      const innerPre: HastNode = {
        type: 'element',
        tagName: 'pre',
        properties: { ...node.properties },
        children: node.children || [],
      };
      node.tagName = 'div';
      node.properties = { className: ['ruan-code-block'] };
      node.children = [
        innerPre,
        {
          type: 'element',
          tagName: 'button',
          properties: {
            type: 'button',
            className: ['ruan-copy-btn'],
            'data-copy-text': codeText,
            'aria-label': 'Copy code block',
          },
          children: [{ type: 'text', value: 'Copy' }],
        },
      ];
    }
  }
}

function extractMermaidCode(node: HastNode): string | null {
  if (node.type !== 'element' || node.tagName?.toLowerCase() !== 'pre') {
    return null;
  }
  const codeNode = node.children?.find(
    (c) => c.type === 'element' && c.tagName?.toLowerCase() === 'code'
  );
  if (!codeNode) return null;
  const classes = getClassList(codeNode);
  if (!classes.some((c) => c === 'language-mermaid')) {
    return null;
  }
  return extractNodeText(codeNode).replace(/\n$/, '');
}

function extractStandaloneFigures(
  node: HastNode,
  currentPath: string
): Array<{ src: string; alt: string }> | null {
  if (node.type !== 'element' || node.tagName?.toLowerCase() !== 'p' || !node.children) {
    return null;
  }
  const meaningful = node.children.filter(
    (c) => !(c.type === 'text' && (!c.value || !c.value.trim()))
  );
  if (
    meaningful.length === 0 ||
    !meaningful.every((c) => c.type === 'element' && c.tagName?.toLowerCase() === 'img')
  ) {
    return null;
  }
  return meaningful.map((img) => {
    const rawSrc = typeof img.properties?.src === 'string' ? img.properties.src : '';
    const alt = typeof img.properties?.alt === 'string' ? img.properties.alt : '';
    const cleaned = rawSrc.replace(/[\u0000-\u0020\u007f]+/g, '').trim();
    const schemeMatch = cleaned.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (schemeMatch) {
      const scheme = schemeMatch[1].toLowerCase();
      const allowed =
        scheme === 'http' ||
        scheme === 'https' ||
        scheme === 'blob' ||
        /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(cleaned);
      return { src: allowed ? cleaned : '', alt };
    }
    return {
      src: resolveAssetRelativePath(rawSrc, currentPath),
      alt,
    };
  });
}

const ALLOWED_HAST_TAGS = new Set([
  // Standard HTML / GFM
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'del', 's', 'u', 'sup', 'sub', 'mark', 'small',
  'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'a', 'img', 'div', 'span', 'button', 'figure', 'figcaption', 'details', 'summary', 'input', 'kbd',
  // KaTeX MathML elements
  'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace',
  'msqrt', 'mroot', 'mfrac', 'msup', 'msub', 'msubsup', 'mover', 'munder', 'munderover',
  'mtable', 'mtr', 'mtd', 'mpadded', 'mphantom', 'menclose', 'mstyle', 'mglyph', 'annotation',
  // KaTeX SVG vector primitives (stretchy radicals/braces)
  'svg', 'path', 'line', 'rect', 'g', 'use',
]);

export function sanitizeHastNode(node: HastNode): HastNode | null {
  if (node.type === 'text') {
    return node;
  }
  if (node.type !== 'element' || !node.tagName) {
    return null;
  }

  const tag = node.tagName.toLowerCase();
  if (!ALLOWED_HAST_TAGS.has(tag)) {
    return null;
  }

  const cleanProps: Record<string, unknown> = {};
  if (node.properties) {
    for (const [key, val] of Object.entries(node.properties)) {
      const lowerKey = key.toLowerCase();
      // Block all event handlers & dangerous DOM properties
      if (
        lowerKey.startsWith('on') ||
        lowerKey === 'srcdoc' ||
        lowerKey === 'formaction' ||
        lowerKey === 'action' ||
        lowerKey === 'innerhtml' ||
        lowerKey === 'outerhtml'
      ) {
        continue;
      }
      if (lowerKey === 'style') {
        if (typeof val === 'string' && isSafeInlineStyle(val)) {
          cleanProps[key] = val;
        }
        continue;
      }
      if (lowerKey === 'href' || lowerKey === 'xlinkhref' || lowerKey === 'xlink:href') {
        if (
          typeof val === 'string' &&
          (val.startsWith('#') || isSafeExternalHref(val))
        ) {
          cleanProps[key] = val;
        }
        continue;
      }
      if (lowerKey === 'src') {
        if (
          typeof val === 'string' &&
          (val.startsWith('/api/asset?') ||
            /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(val) ||
            /^https?:\/\//i.test(val) ||
            val.startsWith('blob:'))
        ) {
          cleanProps[key] = val;
        }
        continue;
      }
      cleanProps[key] = val;
    }
  }

  if (tag === 'input') {
    if (cleanProps.type !== 'checkbox') return null;
    cleanProps.disabled = true;
  }

  const sanitizedChildren: HastNode[] = [];
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const cleanChild = sanitizeHastNode(child);
      if (cleanChild) sanitizedChildren.push(cleanChild);
    }
  }

  return {
    type: 'element',
    tagName: tag,
    properties: cleanProps,
    children: sanitizedChildren,
  };
}

function serializeNodes(nodes: HastNode[]): string {
  if (nodes.length === 0) return '';
  return String(
    htmlSerializer.stringify({
      type: 'root',
      children: nodes,
    } as never)
  );
}

export function compileMarkdownToSections(markdown: string, currentPath: string): CompiledSection[] {
  const preprocessed = preprocessObsidianMarkdown(markdown);
  const mdast = markdownProcessor.parse(preprocessed);
  const hast = markdownProcessor.runSync(mdast) as unknown as HastNode;
  const topNodes = hast.children || [];

  const sections: CompiledSection[] = [];
  const headingSlugger = new HeadingSlugger();
  let currentBlocks: CompiledBlock[] = [];
  let htmlBuffer: HastNode[] = [];
  let blockCounter = 0;

  const flushHtml = () => {
    if (htmlBuffer.length === 0) return;
    const html = serializeNodes(htmlBuffer);
    htmlBuffer = [];
    if (html.trim()) {
      currentBlocks.push({
        id: `b-${blockCounter++}`,
        kind: 'html',
        html,
      });
    }
  };

  const flushSection = () => {
    flushHtml();
    if (currentBlocks.length > 0) {
      sections.push({
        id: `s-${sections.length}`,
        blocks: currentBlocks,
      });
      currentBlocks = [];
    }
  };

  for (const node of topNodes) {
    if (node.type === 'text' && (!node.value || !node.value.trim())) {
      continue;
    }

    const isH2 = node.type === 'element' && node.tagName?.toLowerCase() === 'h2';
    if (isH2 && (htmlBuffer.length > 0 || currentBlocks.length > 0)) {
      flushSection();
    }

    const mermaidCode = extractMermaidCode(node);
    if (mermaidCode !== null) {
      flushHtml();
      currentBlocks.push({
        id: `m-${blockCounter++}`,
        kind: 'mermaid',
        code: mermaidCode,
      });
      continue;
    }

    const figures = extractStandaloneFigures(node, currentPath);
    if (figures) {
      flushHtml();
      for (const fig of figures) {
        currentBlocks.push({
          id: `f-${blockCounter++}`,
          kind: 'figure',
          src: fig.src,
          alt: fig.alt,
        });
      }
      continue;
    }

    decorateHastNode(node, currentPath, headingSlugger);
    const sanitized = sanitizeHastNode(node);
    if (sanitized) {
      htmlBuffer.push(sanitized);
    }
  }

  flushSection();
  return sections;
}
