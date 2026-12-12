import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createServer as createViteServer } from 'vite';
import { load as parseYaml } from 'js-yaml';
import type {
  FileEntry,
  NoteDocument,
  NoteFrontmatter,
  SearchHit,
  SyncReport,
  VaultManifest,
} from './src/types/vault.js';
import { FALLBACK_MANIFEST, FALLBACK_NOTES } from './src/data/fallbackVault.js';
import {
  buildManifestFromTree,
  extractNoteHeadings,
  listAllAssetEntries,
  slugifyHeading,
  type GitTreeItem,
} from './src/utils/vaultLinks.js';
import {
  isAllowedOutboundGitHubUrl,
  sanitizeSvgMarkup,
  validateAssetMagicBytes,
  validateSafeVaultPath,
} from './src/utils/security.js';

export {
  isAllowedOutboundGitHubUrl,
  sanitizeSvgMarkup,
  slugifyHeading,
  validateAssetMagicBytes,
  validateSafeVaultPath,
};

const PORT = Number(process.env.PORT || 3000);
const GITHUB_OWNER = process.env.VAULT_GITHUB_OWNER || 'priyankparan';
const GITHUB_REPO = process.env.VAULT_GITHUB_REPO || 'Ruan-Annotations';
const GITHUB_BRANCH = process.env.VAULT_GITHUB_BRANCH || 'main';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';

const CACHE_DIR = path.resolve(process.cwd(), '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'ruan-vault-cache.json');
const CACHE_SCHEMA_VERSION = 2;
const GITHUB_MANIFEST_TTL_MS = 5 * 60 * 1000;
const FALLBACK_RETRY_TTL_MS = 15 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_NOTE_BYTES = 5 * 1024 * 1024;
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const MAX_PATH_LENGTH = 512;
const MAX_SEARCH_QUERY_LENGTH = 300;

interface CachedNote {
  sha: string;
  doc: NoteDocument;
}

class LruCache<K, V> {
  private readonly maxEntries: number;
  private readonly map = new Map<K, V>();

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }

  entries(): IterableIterator<[K, V]> {
    return this.map.entries();
  }
}

let cachedManifest: VaultManifest | null = null;
let cachedManifestAt = 0;
let lastFallbackAt = 0;
let manifestInFlight: Promise<VaultManifest> | null = null;
const noteCache = new LruCache<string, CachedNote>(300);
const noteInFlight = new Map<string, Promise<NoteDocument | null>>();
const assetCache = new LruCache<string, { sha: string; contentType: string; data: Buffer }>(150);
let indexingInFlight: Promise<{ indexed: number; total: number }> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  if (!isAllowedOutboundGitHubUrl(url)) {
    throw new Error('Blocked outbound request to non-allowlisted host');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: 'error',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function loadDiskCache(): Promise<void> {
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as {
      schemaVersion?: number;
      manifest?: VaultManifest;
      notes?: Array<[string, CachedNote]>;
    };
    if (parsed.schemaVersion !== CACHE_SCHEMA_VERSION) {
      return;
    }
    if (parsed.manifest && parsed.manifest.source === 'github') {
      cachedManifest = parsed.manifest;
      cachedManifestAt = Date.now();
    }
    if (Array.isArray(parsed.notes)) {
      for (const [k, v] of parsed.notes) {
        if (
          typeof k === 'string' &&
          k !== '__proto__' &&
          k !== 'constructor' &&
          k !== 'prototype' &&
          v?.doc &&
          typeof v.sha === 'string'
        ) {
          noteCache.set(k, v);
        }
      }
    }
  } catch {
    // Disk cache missing or corrupt — start cold safely
  }
}

function scheduleDiskPersist(): void {
  if (process.env.RUAN_DISABLE_DISK_CACHE === '1') return;
  if (persistTimer) return;
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    try {
      if (!cachedManifest || cachedManifest.source !== 'github') return;
      await fs.mkdir(CACHE_DIR, { recursive: true });
      const payload = {
        schemaVersion: CACHE_SCHEMA_VERSION,
        manifest: cachedManifest,
        notes: Array.from(noteCache.entries()),
      };
      await fs.writeFile(CACHE_FILE, JSON.stringify(payload), 'utf-8');
    } catch {
      // Ignore ephemeral/read-only filesystem errors
    }
  }, 1500);
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'ruan-annotations-reader',
    Accept: 'application/vnd.github+json',
  };
  if (GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
  }
  return headers;
}

function parseNoteContent(notePath: string, rawContent: string, sha: string): NoteDocument {
  let frontmatter: NoteFrontmatter = {};
  let body = rawContent;

  const fmMatch = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    try {
      const parsed = parseYaml(fmMatch[1]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        frontmatter = parsed as NoteFrontmatter;
      }
    } catch {
      frontmatter = {};
    }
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

async function fetchGitHubManifest(): Promise<VaultManifest> {
  const treeUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/trees/${GITHUB_BRANCH}?recursive=1`;
  const response = await fetchWithTimeout(treeUrl, { headers: githubHeaders() });
  if (!response.ok) {
    throw new Error(`GitHub tree request failed with status ${response.status}`);
  }
  const payload = (await response.json()) as { tree?: GitTreeItem[] };
  if (!Array.isArray(payload.tree)) {
    throw new Error('Invalid GitHub tree payload');
  }
  return buildManifestFromTree(payload.tree, GITHUB_REPO);
}

async function getManifest(forceRefresh = false): Promise<VaultManifest> {
  const now = Date.now();
  if (!forceRefresh && cachedManifest) {
    if (cachedManifest.source === 'github' && now - cachedManifestAt < GITHUB_MANIFEST_TTL_MS) {
      return cachedManifest;
    }
    if (cachedManifest.source === 'bundled' && now - lastFallbackAt < FALLBACK_RETRY_TTL_MS) {
      return cachedManifest;
    }
  }

  if (manifestInFlight && !forceRefresh) {
    return manifestInFlight;
  }

  const run = (async () => {
    const fetchTime = Date.now();
    try {
      const manifest = await fetchGitHubManifest();
      cachedManifest = manifest;
      cachedManifestAt = fetchTime;
      scheduleDiskPersist();
      return manifest;
    } catch (err) {
      if (cachedManifest && cachedManifest.source === 'github') {
        return cachedManifest;
      }
      console.warn('GitHub manifest unavailable, using bundled fallback vault:', err);
      lastFallbackAt = fetchTime;
      cachedManifest = {
        ...FALLBACK_MANIFEST,
        last_synced_at: new Date().toISOString(),
      };
      return cachedManifest;
    }
  })().finally(() => {
    if (manifestInFlight === run) {
      manifestInFlight = null;
    }
  });

  manifestInFlight = run;
  return run;
}

function listAllMarkdownEntries(manifest: VaultManifest): FileEntry[] {
  const entries: FileEntry[] = [...manifest.root_docs];
  for (const subject of manifest.subjects) {
    if (subject.index) entries.push(subject.index);
    if (subject.cheatsheet) entries.push(subject.cheatsheet);
    entries.push(...subject.chapters, ...subject.other_notes);
  }
  return entries;
}

async function loadNote(notePath: string): Promise<NoteDocument | null> {
  const safePath = validateSafeVaultPath(notePath);
  if (!safePath) return null;

  const manifest = await getManifest();
  const entry = listAllMarkdownEntries(manifest).find((item) => item.path === safePath);
  if (!entry) {
    return null;
  }

  const expectedSha = entry.sha256;
  const cached = noteCache.get(safePath);
  if (cached && cached.sha === expectedSha) {
    return cached.doc;
  }

  const pending = noteInFlight.get(safePath);
  if (pending) {
    return pending;
  }

  const task = (async (): Promise<NoteDocument | null> => {
    if (manifest.source === 'bundled' && FALLBACK_NOTES[safePath]) {
      const doc = parseNoteContent(safePath, FALLBACK_NOTES[safePath], expectedSha);
      noteCache.set(safePath, { sha: expectedSha, doc });
      return doc;
    }

    const encodedPath = safePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${encodedPath}`;

    try {
      const resp = await fetchWithTimeout(rawUrl, {
        headers: { 'User-Agent': 'ruan-annotations-reader' },
      });
      if (resp.ok) {
        const declaredLen = Number(resp.headers.get('content-length') || 0);
        if (declaredLen > MAX_NOTE_BYTES) {
          return null;
        }
        const content = await resp.text();
        if (Buffer.byteLength(content, 'utf8') > MAX_NOTE_BYTES) {
          return null;
        }
        const doc = parseNoteContent(safePath, content, expectedSha);
        noteCache.set(safePath, { sha: expectedSha, doc });
        scheduleDiskPersist();
        return doc;
      }
    } catch {
      // Fall through to cached stale version or bundled fallback
    }

    if (cached) {
      return cached.doc;
    }

    if (FALLBACK_NOTES[safePath]) {
      // Serve bundled snapshot transiently without poisoning noteCache under GitHub's SHA
      return parseNoteContent(safePath, FALLBACK_NOTES[safePath], expectedSha);
    }

    return null;
  })().finally(() => {
    noteInFlight.delete(safePath);
  });

  noteInFlight.set(safePath, task);
  return task;
}

async function indexAllNotes(): Promise<{ indexed: number; total: number }> {
  if (indexingInFlight) return indexingInFlight;

  indexingInFlight = (async () => {
    const manifest = await getManifest();
    const entries = listAllMarkdownEntries(manifest);
    const pending = entries.filter((entry) => {
      const cached = noteCache.get(entry.path);
      return !cached || cached.sha !== entry.sha256;
    });

    const batchSize = 10;
    for (let i = 0; i < pending.length; i += batchSize) {
      const chunk = pending.slice(i, i + batchSize);
      await Promise.all(chunk.map((entry) => loadNote(entry.path).catch(() => null)));
    }

    const indexed = entries.reduce((sum, entry) => sum + (noteCache.has(entry.path) ? 1 : 0), 0);
    return {
      indexed,
      total: entries.length,
    };
  })().finally(() => {
    indexingInFlight = null;
  });

  return indexingInFlight;
}

export async function createApp() {
  await loadDiskCache();

  const isProd = process.env.NODE_ENV === 'production';
  const isTest = process.env.RUAN_NO_VITE === '1';

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(compression());

  // Highest-security HTTP headers (iframe-preview compatible via xFrameOptions: false)
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'self'"],
          // Zero 'unsafe-inline' scripts in production and tests (theme init runs from /theme-init.js)
          'script-src': isProd || isTest ? ["'self'"] : ["'self'", "'unsafe-inline'"],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'"],
          'worker-src': ["'self'", 'blob:'],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'frame-src': ["'none'"],
        },
      },
      xFrameOptions: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'no-referrer' },
      dnsPrefetchControl: { allow: false },
      hsts: isProd
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
    })
  );

  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=(), browsing-topics=()'
    );
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  const apiReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down briefly.' },
  });

  const syncLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many sync requests, please wait a few minutes.' },
  });

  const indexLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many indexing requests, please wait a few minutes.' },
  });

  // Same-origin & custom-header CSRF protection for state-changing POST endpoints
  const requireSameOriginPost: express.RequestHandler = (req, res, next) => {
    const origin = req.get('origin');
    const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
    if (origin) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        if (!host || originHost !== host) {
          return res.status(403).json({ error: 'Cross-origin POST requests are not allowed' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid Origin header' });
      }
    }
    const fetchSite = (req.get('sec-fetch-site') || '').toLowerCase();
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      return res.status(403).json({ error: 'Cross-site requests are not allowed' });
    }
    if (req.get('x-ruan-request') !== '1') {
      return res.status(403).json({ error: 'Missing required request verification header' });
    }
    return next();
  };

  app.use('/api', apiReadLimiter);

  app.get('/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      manifestSource: cachedManifest?.source ?? 'uninitialized',
      cachedNotes: noteCache.size,
      cachedAssets: assetCache.size,
    });
  });

  app.get('/api/manifest', async (_req, res) => {
    const manifest = await getManifest();
    res.json({
      manifest,
      cachedNotesCount: noteCache.size,
    });
  });

  app.get('/api/note', async (req, res) => {
    const notePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!notePath || notePath.length > MAX_PATH_LENGTH) {
      return res.status(400).json({ error: 'Missing or invalid "path" query parameter' });
    }
    const doc = await loadNote(notePath);
    if (!doc) {
      return res.status(404).json({ error: 'Note not found' });
    }
    return res.json(doc);
  });

  app.get('/api/asset', async (req, res) => {
    const assetPath = typeof req.query.path === 'string' ? req.query.path : '';
    const safePath = validateSafeVaultPath(assetPath);
    if (!safePath || !/^[^/]+\/assets\/[^/]+\.(png|jpe?g|svg|webp)$/i.test(safePath)) {
      return res.status(400).json({ error: 'Invalid asset path' });
    }

    // Strict manifest-pinned allowlist: prevent probing arbitrary upstream paths
    const manifest = await getManifest();
    const manifestAsset = listAllAssetEntries(manifest).find((item) => item.path === safePath);
    if (!manifestAsset) {
      return res.status(404).json({ error: 'Asset not listed in vault manifest' });
    }

    const sendAsset = (contentType: string, data: Buffer) => {
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (contentType === 'image/svg+xml') {
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
      }
      return res.send(data);
    };

    const cached = assetCache.get(safePath);
    if (cached && cached.sha === manifestAsset.sha256) {
      return sendAsset(cached.contentType, cached.data);
    }

    const encodedPath = safePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${encodedPath}`;

    try {
      const resp = await fetchWithTimeout(rawUrl, {
        headers: { 'User-Agent': 'ruan-annotations-reader' },
      });
      if (!resp.ok) {
        return res.status(404).json({ error: 'Asset not present in vault' });
      }
      const declaredLen = Number(resp.headers.get('content-length') || 0);
      if (declaredLen > MAX_ASSET_BYTES) {
        return res.status(413).json({ error: 'Asset exceeds maximum allowed size' });
      }
      const arrayBuf = await resp.arrayBuffer();
      if (arrayBuf.byteLength > MAX_ASSET_BYTES) {
        return res.status(413).json({ error: 'Asset exceeds maximum allowed size' });
      }

      const ext = path.extname(safePath).toLowerCase();
      let buffer: Buffer = Buffer.from(arrayBuf);
      if (!validateAssetMagicBytes(ext, buffer)) {
        return res.status(415).json({ error: 'Asset signature does not match file type' });
      }

      const contentType =
        ext === '.png'
          ? 'image/png'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : ext === '.svg'
              ? 'image/svg+xml'
              : ext === '.webp'
                ? 'image/webp'
                : 'application/octet-stream';

      if (ext === '.svg') {
        const sanitizedSvg = sanitizeSvgMarkup(buffer.toString('utf8'));
        buffer = Buffer.from(sanitizedSvg, 'utf8');
      }

      assetCache.set(safePath, { sha: manifestAsset.sha256, contentType, data: buffer });
      return sendAsset(contentType, buffer);
    } catch {
      return res.status(404).json({ error: 'Failed to load asset' });
    }
  });

  app.get('/api/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const query = rawQuery.slice(0, MAX_SEARCH_QUERY_LENGTH).trim();
    const subjectFilter = typeof req.query.subject === 'string' ? req.query.subject : '';
    const manifest = await getManifest();
    const entries = listAllMarkdownEntries(manifest).filter(
      (entry) => !subjectFilter || entry.path.startsWith(`${subjectFilter}/`)
    );
    const scopedIndexedCount = entries.reduce((sum, entry) => sum + (noteCache.has(entry.path) ? 1 : 0), 0);

    if (!query) {
      return res.json({
        hits: [],
        indexedCount: scopedIndexedCount,
        totalNotes: entries.length,
      });
    }

    const qLower = query.toLowerCase();
    const hits: SearchHit[] = [];
    const seenPaths = new Set<string>();

    for (const entry of entries) {
      if (hits.length >= 60) break;
      const cleanName = entry.name.replace(/\.md$/i, '').replace(/-/g, ' ');
      if (cleanName.toLowerCase().includes(qLower) || entry.path.toLowerCase().includes(qLower)) {
        const parts = entry.path.split('/');
        hits.push({
          path: entry.path,
          name: entry.name,
          subject: parts.length > 1 ? parts[0] : null,
          matchType: 'title',
          snippet: entry.path,
        });
        seenPaths.add(entry.path);
      }
    }

    for (const entry of entries) {
      if (hits.length >= 60) break;
      const cached = noteCache.get(entry.path);
      if (!cached) continue;
      const doc = cached.doc;

      const headingHit = doc.headings.find((h) => h.text.toLowerCase().includes(qLower));
      if (headingHit && !seenPaths.has(entry.path)) {
        hits.push({
          path: entry.path,
          name: entry.name,
          subject: doc.subject,
          matchType: 'heading',
          snippet: headingHit.text,
          headingSlug: headingHit.slug,
        });
        seenPaths.add(entry.path);
        continue;
      }

      const idx = doc.body.toLowerCase().indexOf(qLower);
      if (idx !== -1 && !seenPaths.has(entry.path)) {
        const start = Math.max(0, idx - 56);
        const end = Math.min(doc.body.length, idx + query.length + 110);
        const rawSnippet = doc.body.slice(start, end).replace(/\s+/g, ' ').trim();
        hits.push({
          path: entry.path,
          name: entry.name,
          subject: doc.subject,
          matchType: 'content',
          snippet: `${start > 0 ? '...' : ''}${rawSnippet}${end < doc.body.length ? '...' : ''}`,
        });
        seenPaths.add(entry.path);
      }
    }

    return res.json({
      hits,
      indexedCount: scopedIndexedCount,
      totalNotes: entries.length,
    });
  });

  app.post('/api/search/index', indexLimiter, requireSameOriginPost, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await indexAllNotes();
    res.json({
      ...result,
      complete: result.indexed >= result.total,
    });
  });

  app.post('/api/sync', syncLimiter, requireSameOriginPost, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const prevManifest = cachedManifest;
    const prevShas = new Map<string, string>();
    if (prevManifest) {
      for (const entry of listAllMarkdownEntries(prevManifest)) {
        prevShas.set(entry.path, entry.sha256);
      }
    }

    const nextManifest = await getManifest(true);
    const nextEntries = listAllMarkdownEntries(nextManifest);
    const nextPaths = new Set(nextEntries.map((e) => e.path));

    const updatedFiles: string[] = [];
    const addedFiles: string[] = [];
    const removedFiles: string[] = [];
    let unchangedCount = 0;

    for (const entry of nextEntries) {
      const prevSha = prevShas.get(entry.path);
      if (!prevSha) {
        addedFiles.push(entry.path);
      } else if (prevSha !== entry.sha256) {
        updatedFiles.push(entry.path);
        noteCache.delete(entry.path);
      } else {
        unchangedCount++;
      }
    }

    for (const prevPath of prevShas.keys()) {
      if (!nextPaths.has(prevPath)) {
        removedFiles.push(prevPath);
        noteCache.delete(prevPath);
      }
    }

    scheduleDiskPersist();

    const report: SyncReport = {
      source: nextManifest.source === 'github' ? 'github' : 'bundled',
      syncedAt: nextManifest.last_synced_at || new Date().toISOString(),
      updatedFiles,
      addedFiles,
      removedFiles,
      unchangedCount,
      totalFiles: nextEntries.length,
      manifest: nextManifest,
    };

    res.json(report);
  });

  if (!isProd && !isTest) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay {}
`);
    });
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/health') {
        return next();
      }
      try {
        const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  }

  // Clean JSON error handler for malformed JSON, oversized bodies, and unexpected API failures
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        return next(err);
      }
      const e = err as { status?: number; statusCode?: number; type?: string };
      if (e?.type === 'entity.too.large' || e?.status === 413 || e?.statusCode === 413) {
        return res.status(413).json({ error: 'Request payload too large' });
      }
      if (e?.type === 'entity.parse.failed' || e?.status === 400 || e?.statusCode === 400) {
        return res.status(400).json({ error: 'Malformed request payload' });
      }
      if (req.path.startsWith('/api/')) {
        return res.status(500).json({ error: 'Internal server error' });
      }
      return res.status(500).type('text/plain').send('Internal server error');
    }
  );

  return app;
}

async function startServer() {
  const app = await createApp();
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ruan Annotations Reader listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (process.env.RUAN_NO_LISTEN !== '1') {
  startServer();
}
