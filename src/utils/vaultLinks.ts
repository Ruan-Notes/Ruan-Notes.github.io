import type { FileEntry, VaultManifest } from '../types/vault';

export function slugifyHeading(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/\$+[^$]*\$+/g, '')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function formatNoteTitle(fileName: string): string {
  const stem = fileName.replace(/\.md$/i, '');
  if (stem === 'INDEX') return 'Syllabus Index';
  if (stem === 'CHEATSHEET') return 'Cheat Sheet';
  if (stem === 'FIGURES-CHECKLIST') return 'Figures Checklist';
  if (stem === 'README') return 'Vault Overview';
  if (stem === 'TRACKER') return 'Study Tracker';
  return stem.replace(/^(\d+)-/, '$1. ').replace(/-/g, ' ');
}

export function getAllMarkdownEntries(manifest: VaultManifest): FileEntry[] {
  const entries: FileEntry[] = [...manifest.root_docs];
  for (const subject of manifest.subjects) {
    if (subject.index) entries.push(subject.index);
    if (subject.cheatsheet) entries.push(subject.cheatsheet);
    entries.push(...subject.chapters, ...subject.other_notes);
  }
  return entries;
}

export function resolveAssetRelativePath(rawSrc: string, currentNotePath: string): string {
  if (/^(https?:|data:|blob:|\/api\/)/.test(rawSrc)) {
    return rawSrc;
  }
  const cleanSrc = rawSrc.replace(/^\.\//, '').replace(/^\/+/, '');
  const dirParts = currentNotePath.split('/');
  dirParts.pop();
  const baseDir = dirParts.join('/');
  const combined = baseDir && !cleanSrc.startsWith(`${baseDir}/`) ? `${baseDir}/${cleanSrc}` : cleanSrc;
  return combined;
}

export function resolveWikiLinkTarget(
  rawTarget: string,
  currentNotePath: string,
  manifest: VaultManifest | null
): { path: string; headingSlug?: string } | null {
  const [rawNotePart, rawHeadingPart] = rawTarget.split('#');
  const notePart = rawNotePart.trim();
  const headingSlug = rawHeadingPart ? slugifyHeading(rawHeadingPart) : undefined;

  if (!notePart) {
    return { path: currentNotePath, headingSlug };
  }

  if (!manifest) {
    return null;
  }

  const allEntries = getAllMarkdownEntries(manifest);
  const currentDirParts = currentNotePath.split('/');
  currentDirParts.pop();
  const currentSubjectDir = currentDirParts.join('/');

  const normalizedTarget = notePart.replace(/^\.\//, '').replace(/\.md$/i, '');
  const candidates: string[] = [];

  if (currentSubjectDir && !normalizedTarget.includes('/')) {
    candidates.push(`${currentSubjectDir}/${normalizedTarget}.md`);
  }
  candidates.push(`${normalizedTarget}.md`);

  for (const candidate of candidates) {
    const exact = allEntries.find((e) => e.path.toLowerCase() === candidate.toLowerCase());
    if (exact) {
      return { path: exact.path, headingSlug };
    }
  }

  // Fallback: match by filename anywhere in vault
  const fileMatch = allEntries.find((e) => {
    const stem = e.name.replace(/\.md$/i, '');
    return stem.toLowerCase() === normalizedTarget.toLowerCase();
  });

  if (fileMatch) {
    return { path: fileMatch.path, headingSlug };
  }

  return null;
}

function normalizeArrayAlignSpec(tex: string): string {
  // Some notes accidentally escape column separators inside \begin{array}{c\|cccc}; KaTeX expects |
  return tex.replace(/\\begin\{array\}\{([^}]*)\}/g, (_m, spec: string) => {
    return `\\begin{array}{${spec.replace(/\\\|/g, '|')}}`;
  });
}

function sanitizeInlineMathOnLine(line: string, isTableRow: boolean): string {
  // Single pass over inline math spans ($...$):
  // 1. Convert escaped \$ inside $...$ to \char36  so remark-math does not prematurely close the span
  // 2. Replace unescaped | inside $...$ on GFM table rows with \vert so remark-gfm does not split cells
  let out = '';
  let i = 0;
  let inMath: '$' | '$$' | null = null;

  while (i < line.length) {
    const ch = line[i];

    // Escaped character
    if (ch === '\\' && i + 1 < line.length) {
      const next = line[i + 1];
      if (next === '$' && inMath !== null) {
        out += '\\char36 ';
      } else {
        out += ch + next;
      }
      i += 2;
      continue;
    }

    if (ch === '$') {
      if (line[i + 1] === '$') {
        if (inMath === '$$') {
          inMath = null;
        } else if (inMath === null) {
          inMath = '$$';
        }
        out += '$$';
        i += 2;
        continue;
      }

      if (inMath === '$') {
        inMath = null;
      } else if (inMath === null) {
        inMath = '$';
      }
      out += '$';
      i += 1;
      continue;
    }

    if (ch === '|' && isTableRow && inMath !== null) {
      out += '\\vert ';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Transforms Obsidian [[WikiLinks]], multi-line/single-line $$ display math,
 * and GFM table math outside code spans/blocks so unified/remark + KaTeX renders cleanly.
 */
export function preprocessObsidianMarkdown(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  let inDisplayMath = false;

  const processedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!inDisplayMath && /^```/.test(trimmed)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;

    // Track multi-line display math blocks (including Obsidian $$\begin{aligned} ... \end{aligned}$$)
    if (inDisplayMath) {
      const bareClose = /^(\s*(?:>\s*)*)\$\$\s*$/.exec(line);
      if (bareClose) {
        inDisplayMath = false;
        return line;
      }
      const trailingClose = /^(\s*(?:>\s*)*)(.+?)\$\$\s*$/.exec(line);
      if (trailingClose) {
        inDisplayMath = false;
        const prefix = trailingClose[1];
        const content = normalizeArrayAlignSpec(trailingClose[2].trimEnd());
        return `${prefix}${content}\n${prefix}$$`;
      }
      return normalizeArrayAlignSpec(line);
    }

    // Bare opening $$ line
    if (/^\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?\$\$\s*$/.test(line)) {
      inDisplayMath = true;
      return line;
    }

    // Standalone single-line $$...$$ display equation -> fenced multi-line display block
    const singleDisplayMatch = line.match(
      /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?)\$\$([^$\n]+?)\$\$\s*$/
    );
    if (singleDisplayMatch) {
      const rawPrefix = singleDisplayMatch[1];
      const expr = normalizeArrayAlignSpec(singleDisplayMatch[2].trim());
      const continuationPrefix = rawPrefix.replace(/([-*+]|\d+\.)\s+$/, (m) => ' '.repeat(m.length));
      if (expr) {
        return `${rawPrefix}$$\n${continuationPrefix}${expr}\n${continuationPrefix}$$`;
      }
    }

    // Obsidian multi-line opening like `$$\begin{aligned}` or `> $$\begin{array}{c|cccc}`
    const openDisplayMatch = line.match(
      /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?)\$\$(.+)$/
    );
    if (openDisplayMatch && !openDisplayMatch[2].includes('$$')) {
      const rawPrefix = openDisplayMatch[1];
      const expr = normalizeArrayAlignSpec(openDisplayMatch[2].trimStart());
      const continuationPrefix = rawPrefix.replace(/([-*+]|\d+\.)\s+$/, (m) => ' '.repeat(m.length));
      inDisplayMath = true;
      return `${rawPrefix}$$\n${continuationPrefix}${expr}`;
    }

    // Split by inline code spans so we don't rewrite [[...]] or math inside `...`
    const parts = line.split(/(`[^`]*`)/g);
    const isTableRow = trimmed.startsWith('|') || /^[^`]*\|[^`]*\|/.test(trimmed);

    return parts
      .map((part, idx) => {
        if (idx % 2 === 1) return part;

        // Handle ![[asset]] embeds
        let out = part.replace(/!\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
          const [target, alt] = inner.split('|');
          const cleanTarget = target.trim();
          const cleanAlt = (alt || cleanTarget).trim();
          return `![${cleanAlt}](./assets/${cleanTarget})`;
        });

        // Handle [[Note#Heading|Label]] and [[Note]]
        out = out.replace(/\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
          const pipeIdx = inner.indexOf('|');
          const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
          const label = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : target.replace(/^.*\//, '')).trim();
          return `[${label}](wikilink://${encodeURIComponent(target)})`;
        });

        if (out.includes('$')) {
          out = sanitizeInlineMathOnLine(out, isTableRow);
        }

        return out;
      })
      .join('');
  });

  return processedLines.join('\n');
}
