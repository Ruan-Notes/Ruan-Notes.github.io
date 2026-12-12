import type {
  FileEntry,
  NoteDocument,
  NoteFrontmatter,
  NoteHeading,
  SubjectEntry,
  VaultManifest,
} from '../types/vault';

export function slugifyHeading(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\$+[^$]*\$+/g, '')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export class HeadingSlugger {
  private readonly counts = new Map<string, number>();

  next(rawText: string): string {
    const base = slugifyHeading(rawText) || 'section';
    const seen = this.counts.get(base) ?? 0;
    this.counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  }
}

export function extractNoteHeadings(body: string): NoteHeading[] {
  const headings: NoteHeading[] = [];
  const slugger = new HeadingSlugger();
  let inCodeFence = false;
  let inDisplayMath = false;

  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inDisplayMath && /^(```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    if (inDisplayMath) {
      if (/\$\$\s*$/.test(trimmed)) {
        inDisplayMath = false;
      }
      continue;
    }

    if (/^\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?\$\$/.test(line) && !/\$\$[^$\n]+\$\$\s*$/.test(line)) {
      inDisplayMath = true;
      continue;
    }

    const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) {
      const cleanedRaw = m[2].replace(/\s+#+\s*$/, '');
      const text = cleanedRaw
        .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
        .replace(/\[\[([^\]]+)\]\]/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      headings.push({
        level: m[1].length,
        text,
        slug: slugger.next(text),
      });
    }
  }

  return headings;
}

const LATEX_DISPLAY_SYMBOLS: ReadonlyArray<[RegExp, string]> = [
  [/\\text\{([^}]*)\}/g, '$1'],
  [/\\mathrm\{([^}]*)\}/g, '$1'],
  [/\\mathbf\{([^}]*)\}/g, '$1'],
  [/\\eta\b/g, 'η'],
  [/\\gamma\b/g, 'γ'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\Delta\b/g, 'Δ'],
  [/\\delta\b/g, 'δ'],
  [/\\theta\b/g, 'θ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\pi\b/g, 'π'],
  [/\\phi\b/g, 'φ'],
  [/\\sigma\b/g, 'σ'],
  [/\\tau\b/g, 'τ'],
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\pm\b/g, '±'],
  [/\\approx\b/g, '≈'],
  [/\\le\b/g, '≤'],
  [/\\ge\b/g, '≥'],
  [/\\infty\b/g, '∞'],
];

/**
 * Formats a Markdown heading for clean sidebar TOC display without raw LaTeX dollar signs.
 */
export function formatHeadingDisplayText(raw: string): string {
  return raw
    .replace(/\$([^$]+)\$/g, (_m, inner: string) => {
      let cleaned = inner;
      for (const [pattern, replacement] of LATEX_DISPLAY_SYMBOLS) {
        cleaned = cleaned.replace(pattern, replacement);
      }
      return cleaned.replace(/[{}]/g, '').replace(/\\([a-zA-Z]+)/g, '$1').trim();
    })
    .replace(/[*`]/g, '')
    .trim();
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

export function listAllAssetEntries(manifest: VaultManifest): FileEntry[] {
  const entries: FileEntry[] = [];
  for (const subject of manifest.subjects) {
    entries.push(...subject.assets);
  }
  return entries;
}

export interface GitTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
}

const IGNORE_TREE_DIRS = new Set(['.git', '.obsidian', '.trash']);

export function buildManifestFromTree(
  items: GitTreeItem[],
  vaultName = 'Ruan-Annotations'
): VaultManifest {
  const blobs = items.filter((item) => item.type === 'blob');
  const rootDocs: FileEntry[] = [];
  const subjectMap = new Map<
    string,
    {
      index: FileEntry | null;
      cheatsheet: FileEntry | null;
      chapters: FileEntry[];
      other_notes: FileEntry[];
      assets: FileEntry[];
    }
  >();

  for (const blob of blobs) {
    const parts = blob.path.split('/');
    if (parts.some((p) => IGNORE_TREE_DIRS.has(p))) continue;

    const fileName = parts[parts.length - 1];
    if (fileName.startsWith('.')) continue;

    const entry: FileEntry = {
      path: blob.path,
      name: fileName,
      size_bytes: blob.size ?? 0,
      sha256: blob.sha,
    };

    if (parts.length === 1) {
      if (fileName.endsWith('.md')) {
        rootDocs.push(entry);
      }
      continue;
    }

    const subjectName = parts[0];
    if (!subjectMap.has(subjectName)) {
      subjectMap.set(subjectName, {
        index: null,
        cheatsheet: null,
        chapters: [],
        other_notes: [],
        assets: [],
      });
    }
    const bucket = subjectMap.get(subjectName)!;

    if (parts.length === 2 && fileName.endsWith('.md')) {
      if (fileName === 'INDEX.md') {
        bucket.index = entry;
      } else if (fileName === 'CHEATSHEET.md') {
        bucket.cheatsheet = entry;
      } else if (/^\d/.test(fileName)) {
        bucket.chapters.push(entry);
      } else {
        bucket.other_notes.push(entry);
      }
    } else if (parts[1] === 'assets' && parts.length === 3) {
      bucket.assets.push(entry);
    }
  }

  rootDocs.sort((a, b) => a.name.localeCompare(b.name));

  const subjects: SubjectEntry[] = Array.from(subjectMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bucket]) => {
      bucket.chapters.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      bucket.other_notes.sort((a, b) => a.name.localeCompare(b.name));
      bucket.assets.sort((a, b) => a.name.localeCompare(b.name));
      return {
        name,
        index: bucket.index,
        cheatsheet: bucket.cheatsheet,
        chapters: bucket.chapters,
        other_notes: bucket.other_notes,
        assets: bucket.assets,
      };
    });

  return {
    vault_name: vaultName,
    subject_count: subjects.length,
    total_chapters: subjects.reduce((sum, s) => sum + s.chapters.length, 0),
    total_assets: subjects.reduce((sum, s) => sum + s.assets.length, 0),
    root_docs: rootDocs,
    subjects,
    source: 'github',
    last_synced_at: new Date().toISOString(),
  };
}

function unquoteScalar(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseSimpleFrontmatter(yamlBlock: string): NoteFrontmatter {
  const fm: NoteFrontmatter = {};
  let currentListKey: string | null = null;

  for (const rawLine of yamlBlock.split(/\r?\n/)) {
    const listMatch = rawLine.match(/^\s*-\s+(.+?)\s*$/);
    if (listMatch && currentListKey) {
      const existing = Array.isArray(fm[currentListKey]) ? (fm[currentListKey] as string[]) : [];
      existing.push(unquoteScalar(listMatch[1]));
      fm[currentListKey] = existing;
      continue;
    }

    const kvMatch = rawLine.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kvMatch) {
      currentListKey = null;
      continue;
    }

    const key = kvMatch[1];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      currentListKey = null;
      continue;
    }

    const rawVal = kvMatch[2].trim();
    if (!rawVal) {
      currentListKey = key;
      fm[key] = [];
      continue;
    }

    currentListKey = null;
    if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      fm[key] = rawVal
        .slice(1, -1)
        .split(',')
        .map((item) => unquoteScalar(item))
        .filter(Boolean);
    } else if (/^\d+$/.test(rawVal)) {
      fm[key] = Number(rawVal);
    } else {
      fm[key] = unquoteScalar(rawVal);
    }
  }

  return fm;
}

export function parseNoteDocument(notePath: string, rawContent: string, sha: string): NoteDocument {
  let frontmatter: NoteFrontmatter = {};
  let body = rawContent;

  const fmMatch = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    frontmatter = parseSimpleFrontmatter(fmMatch[1]);
    body = rawContent.slice(fmMatch[0].length);
  }

  const headings = extractNoteHeadings(body);
  const parts = notePath.split('/');
  const subject = parts.length > 1 ? parts[0] : null;
  const name = parts[parts.length - 1] || notePath;
  const words = body.trim().split(/\s+/).filter(Boolean).length;

  return {
    path: notePath,
    name,
    subject,
    sha256: sha,
    content: rawContent,
    body,
    frontmatter,
    headings,
    wordCount: words,
    readingMinutes: Math.max(1, Math.round(words / 210)),
  };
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
