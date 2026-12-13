export interface FileEntry {
  path: string;
  name: string;
  size_bytes: number;
  sha256: string;
}

export interface SubjectEntry {
  name: string;
  index: FileEntry | null;
  cheatsheet: FileEntry | null;
  chapters: FileEntry[];
  other_notes: FileEntry[];
  assets: FileEntry[];
}

export interface VaultManifest {
  vault_name: string;
  subject_count: number;
  total_chapters: number;
  total_assets: number;
  root_docs: FileEntry[];
  subjects: SubjectEntry[];
  source?: 'github' | 'bundled';
  last_synced_at?: string;
}

export interface NoteHeading {
  level: number;
  text: string;
  slug: string;
}

export interface NoteFrontmatter {
  subject?: string;
  topic?: number | string;
  status?: string;
  tags?: string[];
  [key: string]: unknown;
}

export interface NoteDocument {
  path: string;
  name: string;
  subject: string | null;
  sha256: string;
  content: string;
  body: string;
  frontmatter: NoteFrontmatter;
  headings: NoteHeading[];
  wordCount: number;
  readingMinutes: number;
}

export interface SearchHit {
  path: string;
  name: string;
  subject: string | null;
  matchType: 'title' | 'heading' | 'content';
  snippet: string;
  headingSlug?: string;
  matchedTerms?: string[];
  score?: number;
}

export interface SyncReport {
  source: 'github' | 'bundled';
  syncedAt: string;
  updatedFiles: string[];
  addedFiles: string[];
  removedFiles: string[];
  unchangedCount: number;
  totalFiles: number;
  manifest: VaultManifest;
}

export type ThemeMode = 'light' | 'sepia' | 'dark' | 'amoled';

export interface ReaderPrefs {
  fontSize: '15px' | '16px' | '17.5px';
  mathScale: '1' | '1.12' | '1.26';
  width: 'focused' | 'wide';
  lineHeight: 'normal' | 'relaxed';
}

