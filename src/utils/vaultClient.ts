import type { NoteDocument, SearchHit, SyncReport, VaultManifest } from '../types/vault';
import { FALLBACK_MANIFEST, FALLBACK_NOTES } from '../data/fallbackVault';
import {
  buildManifestFromTree,
  getAllMarkdownEntries,
  listAllAssetEntries,
  parseNoteDocument,
  type GitTreeItem,
} from './vaultLinks';
import {
  isAllowedOutboundGitHubUrl,
  sanitizeSvgMarkup,
  validateAssetMagicBytes,
  validateSafeVaultPath,
} from './security';

const GITHUB_OWNER = import.meta.env.VITE_VAULT_GITHUB_OWNER || 'priyankparan';
const GITHUB_REPO = import.meta.env.VITE_VAULT_GITHUB_REPO || 'Ruan-Annotations';
const GITHUB_BRANCH = import.meta.env.VITE_VAULT_GITHUB_BRANCH || 'main';

const STATIC_MANIFEST_KEY = 'ruan_static_manifest_v1';
const STATIC_MANIFEST_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_NOTE_BYTES = 5 * 1024 * 1024;
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const MAX_STATIC_INDEX_CACHE = 300;
const MAX_ASSET_BLOB_CACHE = 120;

interface StaticSearchRecord {
  path: string;
  name: string;
  subject: string | null;
  sha256: string;
  headings: Array<{ text: string; slug: string }>;
  body: string;
}

let detectedStaticBackend = false;
let staticManifestCache: VaultManifest | null = null;
const staticNoteIndex = new Map<string, StaticSearchRecord>();
const noteFetchInFlight = new Map<string, Promise<NoteDocument>>();
const assetUrlCache = new Map<string, string>();
const assetFetchInFlight = new Map<string, Promise<string | null>>();
let staticIndexPromise: Promise<void> | null = null;

function isConfiguredStaticMode(): boolean {
  if (import.meta.env.VITE_STATIC_SITE === 'true' || detectedStaticBackend) {
    return true;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.github.io') || window.location.protocol === 'file:') {
      return true;
    }
  }
  return false;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGitHubJson(url: string): Promise<Response> {
  if (!isAllowedOutboundGitHubUrl(url)) {
    throw new Error('Blocked non-GitHub outbound URL');
  }
  return fetchWithTimeout(url, {
    headers: { Accept: 'application/vnd.github+json' },
  });
}

async function fetchGitHubRaw(encodedPath: string): Promise<Response> {
  const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${encodedPath}`;
  if (!isAllowedOutboundGitHubUrl(rawUrl)) {
    throw new Error('Blocked non-GitHub raw URL');
  }
  return fetchWithTimeout(rawUrl);
}

function readCachedStaticManifest(): VaultManifest | null {
  try {
    const raw = localStorage.getItem(STATIC_MANIFEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; manifest?: VaultManifest };
    if (!parsed?.manifest || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > STATIC_MANIFEST_TTL_MS) return null;
    return parsed.manifest;
  } catch {
    return null;
  }
}

function writeCachedStaticManifest(manifest: VaultManifest): void {
  try {
    if (manifest.source !== 'github') return;
    localStorage.setItem(
      STATIC_MANIFEST_KEY,
      JSON.stringify({ savedAt: Date.now(), manifest })
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

function recordStaticNoteForSearch(doc: NoteDocument): void {
  if (staticNoteIndex.has(doc.path)) {
    staticNoteIndex.delete(doc.path);
  } else if (staticNoteIndex.size >= MAX_STATIC_INDEX_CACHE) {
    const oldest = staticNoteIndex.keys().next().value;
    if (oldest !== undefined) staticNoteIndex.delete(oldest);
  }
  staticNoteIndex.set(doc.path, {
    path: doc.path,
    name: doc.name,
    subject: doc.subject,
    sha256: doc.sha256,
    headings: doc.headings.map((h) => ({ text: h.text, slug: h.slug })),
    body: doc.body,
  });
}

async function loadPrebuiltStaticManifest(): Promise<VaultManifest | null> {
  try {
    const resp = await fetchWithTimeout('./vault-data/manifest.json');
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || !contentType.includes('application/json')) return null;
    const data = (await resp.json()) as VaultManifest;
    if (!Array.isArray(data?.subjects)) return null;
    return data;
  } catch {
    return null;
  }
}

async function ensurePrebuiltStaticSearchIndex(): Promise<void> {
  if (staticIndexPromise) return staticIndexPromise;
  staticIndexPromise = (async () => {
    try {
      const resp = await fetchWithTimeout('./vault-data/search-index.json');
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) return;
      const items = (await resp.json()) as StaticSearchRecord[];
      if (!Array.isArray(items)) return;
      for (const item of items) {
        if (item?.path && typeof item.body === 'string' && !staticNoteIndex.has(item.path)) {
          staticNoteIndex.set(item.path, item);
        }
      }
    } catch {
      // Prebuilt search index optional
    }
  })();
  return staticIndexPromise;
}

async function fetchLiveGitHubManifest(): Promise<VaultManifest> {
  const treeUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/trees/${GITHUB_BRANCH}?recursive=1`;
  const resp = await fetchGitHubJson(treeUrl);
  if (!resp.ok) {
    throw new Error(`GitHub tree request failed (${resp.status})`);
  }
  const payload = (await resp.json()) as { tree?: GitTreeItem[] };
  if (!Array.isArray(payload.tree)) {
    throw new Error('Invalid GitHub tree payload');
  }
  return buildManifestFromTree(payload.tree, GITHUB_REPO);
}

async function loadStaticManifest(): Promise<VaultManifest> {
  if (staticManifestCache) return staticManifestCache;

  const stored = readCachedStaticManifest();
  if (stored) {
    staticManifestCache = stored;
    void ensurePrebuiltStaticSearchIndex();
    return stored;
  }

  const prebuilt = await loadPrebuiltStaticManifest();
  if (prebuilt) {
    staticManifestCache = prebuilt;
    void ensurePrebuiltStaticSearchIndex();
    return prebuilt;
  }

  try {
    const live = await fetchLiveGitHubManifest();
    staticManifestCache = live;
    writeCachedStaticManifest(live);
    return live;
  } catch {
    const fallback: VaultManifest = {
      ...FALLBACK_MANIFEST,
      last_synced_at: new Date().toISOString(),
    };
    staticManifestCache = fallback;
    return fallback;
  }
}

export async function fetchManifest(): Promise<VaultManifest> {
  if (!isConfiguredStaticMode()) {
    try {
      const resp = await fetchWithTimeout('/api/manifest');
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        const data = (await resp.json()) as { manifest: VaultManifest };
        return data.manifest;
      }
      // Static host (like custom-domain GitHub Pages) returned 404 or index.html
      detectedStaticBackend = true;
    } catch {
      detectedStaticBackend = true;
    }
  }
  return loadStaticManifest();
}

export async function fetchNote(
  notePath: string,
  manifest: VaultManifest | null
): Promise<NoteDocument> {
  const existing = noteFetchInFlight.get(notePath);
  if (existing) return existing;

  const task = (async () => {
    if (!isConfiguredStaticMode()) {
      const resp = await fetchWithTimeout(`/api/note?path=${encodeURIComponent(notePath)}`);
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        return (await resp.json()) as NoteDocument;
      }
      if (resp.status !== 404 || !contentType.includes('application/json')) {
        detectedStaticBackend = true;
      } else {
        throw new Error(`Note not found (${notePath})`);
      }
    }

    const safePath = validateSafeVaultPath(notePath);
    if (!safePath) {
      throw new Error(`Invalid note path (${notePath})`);
    }

    const activeManifest = manifest || (await loadStaticManifest());
    const entry = getAllMarkdownEntries(activeManifest).find((item) => item.path === safePath);
    if (!entry) {
      throw new Error(`Note not found (${safePath})`);
    }

    if (activeManifest.source === 'bundled' && FALLBACK_NOTES[safePath]) {
      const doc = parseNoteDocument(safePath, FALLBACK_NOTES[safePath], entry.sha256);
      recordStaticNoteForSearch(doc);
      return doc;
    }

    const encodedPath = safePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    try {
      const resp = await fetchGitHubRaw(encodedPath);
      if (resp.ok) {
        const declaredLen = Number(resp.headers.get('content-length') || 0);
        if (declaredLen > MAX_NOTE_BYTES) {
          throw new Error('Note exceeds maximum allowed size');
        }
        const rawText = await resp.text();
        if (new TextEncoder().encode(rawText).byteLength > MAX_NOTE_BYTES) {
          throw new Error('Note exceeds maximum allowed size');
        }
        const doc = parseNoteDocument(safePath, rawText, entry.sha256);
        recordStaticNoteForSearch(doc);
        return doc;
      }
    } catch {
      // Fall through to bundled snapshot if present
    }

    if (FALLBACK_NOTES[safePath]) {
      const doc = parseNoteDocument(safePath, FALLBACK_NOTES[safePath], entry.sha256);
      recordStaticNoteForSearch(doc);
      return doc;
    }

    throw new Error(`Note not found (${safePath})`);
  })().finally(() => {
    noteFetchInFlight.delete(notePath);
  });

  noteFetchInFlight.set(notePath, task);
  return task;
}

export async function resolveSafeAssetUrl(
  rawSrc: string,
  manifest: VaultManifest | null
): Promise<string | null> {
  if (!rawSrc) return null;
  if (rawSrc.startsWith('http') || rawSrc.startsWith('data:') || rawSrc.startsWith('blob:')) {
    return rawSrc;
  }

  if (!isConfiguredStaticMode()) {
    return rawSrc.startsWith('/api/')
      ? rawSrc
      : `/api/asset?path=${encodeURIComponent(rawSrc)}`;
  }

  const safePath = validateSafeVaultPath(rawSrc);
  if (!safePath || !/^[^/]+\/assets\/[^/]+\.(png|jpe?g|svg|webp)$/i.test(safePath)) {
    return null;
  }

  const activeManifest = manifest || (await loadStaticManifest());
  const manifestAsset = listAllAssetEntries(activeManifest).find((item) => item.path === safePath);
  if (!manifestAsset) {
    return null;
  }

  const cacheKey = `${safePath}:${manifestAsset.sha256}`;
  const cached = assetUrlCache.get(cacheKey);
  if (cached) {
    assetUrlCache.delete(cacheKey);
    assetUrlCache.set(cacheKey, cached);
    return cached;
  }

  const pending = assetFetchInFlight.get(cacheKey);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    const encodedPath = safePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    try {
      const resp = await fetchGitHubRaw(encodedPath);
      if (!resp.ok) return null;
      const declaredLen = Number(resp.headers.get('content-length') || 0);
      if (declaredLen > MAX_ASSET_BYTES) return null;

      const bytes = new Uint8Array(await resp.arrayBuffer());
      if (bytes.byteLength > MAX_ASSET_BYTES) return null;

      const dotIdx = safePath.lastIndexOf('.');
      const ext = dotIdx >= 0 ? safePath.slice(dotIdx).toLowerCase() : '';
      if (!validateAssetMagicBytes(ext, bytes)) {
        return null;
      }

      let blob: Blob;
      if (ext === '.svg') {
        const sanitized = sanitizeSvgMarkup(new TextDecoder().decode(bytes));
        blob = new Blob([sanitized], { type: 'image/svg+xml' });
      } else {
        const mime =
          ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : 'image/jpeg';
        blob = new Blob([bytes], { type: mime });
      }

      const objectUrl = URL.createObjectURL(blob);
      if (assetUrlCache.size >= MAX_ASSET_BLOB_CACHE) {
        const oldest = assetUrlCache.entries().next().value;
        if (oldest) {
          assetUrlCache.delete(oldest[0]);
          URL.revokeObjectURL(oldest[1]);
        }
      }
      assetUrlCache.set(cacheKey, objectUrl);
      return objectUrl;
    } catch {
      return null;
    }
  })().finally(() => {
    assetFetchInFlight.delete(cacheKey);
  });

  assetFetchInFlight.set(cacheKey, task);
  return task;
}

export async function searchVault(
  query: string,
  subjectFilter: string,
  manifest: VaultManifest | null,
  signal?: AbortSignal
): Promise<{ hits: SearchHit[]; indexedCount: number; totalNotes: number }> {
  if (!isConfiguredStaticMode()) {
    const params = new URLSearchParams({ q: query });
    if (subjectFilter) params.set('subject', subjectFilter);
    const resp = await fetch(`/api/search?${params.toString()}`, { signal });
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.includes('application/json')) {
      return (await resp.json()) as {
        hits: SearchHit[];
        indexedCount: number;
        totalNotes: number;
      };
    }
    detectedStaticBackend = true;
  }

  const activeManifest = manifest || (await loadStaticManifest());
  await ensurePrebuiltStaticSearchIndex();

  const entries = getAllMarkdownEntries(activeManifest).filter(
    (entry) => !subjectFilter || entry.path.startsWith(`${subjectFilter}/`)
  );
  const indexedCount = entries.reduce(
    (sum, entry) => sum + (staticNoteIndex.has(entry.path) ? 1 : 0),
    0
  );

  const trimmed = query.trim();
  if (!trimmed) {
    return { hits: [], indexedCount, totalNotes: entries.length };
  }

  const qLower = trimmed.toLowerCase();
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
    const record = staticNoteIndex.get(entry.path);
    if (!record) continue;

    const headingHit = record.headings.find((h) => h.text.toLowerCase().includes(qLower));
    if (headingHit && !seenPaths.has(entry.path)) {
      hits.push({
        path: entry.path,
        name: entry.name,
        subject: record.subject,
        matchType: 'heading',
        snippet: headingHit.text,
        headingSlug: headingHit.slug,
      });
      seenPaths.add(entry.path);
      continue;
    }

    const idx = record.body.toLowerCase().indexOf(qLower);
    if (idx !== -1 && !seenPaths.has(entry.path)) {
      const start = Math.max(0, idx - 56);
      const end = Math.min(record.body.length, idx + trimmed.length + 110);
      const rawSnippet = record.body.slice(start, end).replace(/\s+/g, ' ').trim();
      hits.push({
        path: entry.path,
        name: entry.name,
        subject: record.subject,
        matchType: 'content',
        snippet: `${start > 0 ? '...' : ''}${rawSnippet}${end < record.body.length ? '...' : ''}`,
      });
      seenPaths.add(entry.path);
    }
  }

  return { hits, indexedCount, totalNotes: entries.length };
}

export async function indexAllVaultNotes(
  manifest: VaultManifest | null
): Promise<{ indexed: number; total: number }> {
  if (!isConfiguredStaticMode()) {
    const resp = await fetch('/api/search/index', {
      method: 'POST',
      headers: { 'X-Ruan-Request': '1' },
    });
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.includes('application/json')) {
      return (await resp.json()) as { indexed: number; total: number };
    }
    detectedStaticBackend = true;
  }

  const activeManifest = manifest || (await loadStaticManifest());
  await ensurePrebuiltStaticSearchIndex();

  const entries = getAllMarkdownEntries(activeManifest);
  const pending = entries.filter((entry) => {
    const rec = staticNoteIndex.get(entry.path);
    return !rec || rec.sha256 !== entry.sha256;
  });

  const batchSize = 10;
  for (let i = 0; i < pending.length; i += batchSize) {
    const chunk = pending.slice(i, i + batchSize);
    await Promise.all(chunk.map((entry) => fetchNote(entry.path, activeManifest).catch(() => null)));
  }

  const indexed = entries.reduce((sum, entry) => sum + (staticNoteIndex.has(entry.path) ? 1 : 0), 0);
  return { indexed, total: entries.length };
}

export async function syncVault(currentManifest: VaultManifest | null): Promise<SyncReport> {
  if (!isConfiguredStaticMode()) {
    const resp = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'X-Ruan-Request': '1' },
    });
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.includes('application/json')) {
      return (await resp.json()) as SyncReport;
    }
    detectedStaticBackend = true;
  }

  const prevManifest = currentManifest || staticManifestCache;
  const prevShas = new Map<string, string>();
  if (prevManifest) {
    for (const entry of getAllMarkdownEntries(prevManifest)) {
      prevShas.set(entry.path, entry.sha256);
    }
  }

  const nextManifest = await fetchLiveGitHubManifest();
  staticManifestCache = nextManifest;
  writeCachedStaticManifest(nextManifest);

  const nextEntries = getAllMarkdownEntries(nextManifest);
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
      staticNoteIndex.delete(entry.path);
    } else {
      unchangedCount++;
    }
  }

  for (const prevPath of prevShas.keys()) {
    if (!nextPaths.has(prevPath)) {
      removedFiles.push(prevPath);
      staticNoteIndex.delete(prevPath);
    }
  }

  return {
    source: 'github',
    syncedAt: nextManifest.last_synced_at || new Date().toISOString(),
    updatedFiles,
    addedFiles,
    removedFiles,
    unchangedCount,
    totalFiles: nextEntries.length,
    manifest: nextManifest,
  };
}
