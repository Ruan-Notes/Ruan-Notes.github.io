import fs from 'node:fs/promises';
import path from 'node:path';
import { FALLBACK_MANIFEST, FALLBACK_NOTES } from '../src/data/fallbackVault.js';
import {
  buildManifestFromTree,
  getAllMarkdownEntries,
  parseNoteDocument,
  type GitTreeItem,
} from '../src/utils/vaultLinks.js';
import { isAllowedOutboundGitHubUrl } from '../src/utils/security.js';
import type { VaultManifest } from '../src/types/vault.js';

const GITHUB_OWNER = process.env.VAULT_GITHUB_OWNER || 'priyankparan';
const GITHUB_REPO = process.env.VAULT_GITHUB_REPO || 'Ruan-Annotations';
const GITHUB_BRANCH = process.env.VAULT_GITHUB_BRANCH || 'main';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';

const MAX_NOTE_BYTES = 5 * 1024 * 1024;
const OUT_DIR = path.resolve(process.cwd(), 'public', 'vault-data');

interface StaticSearchRecord {
  path: string;
  name: string;
  subject: string | null;
  sha256: string;
  headings: Array<{ text: string; slug: string }>;
  body: string;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isAllowedOutboundGitHubUrl(url)) {
    throw new Error(`Blocked outbound URL: ${url}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  let manifest: VaultManifest;
  const searchIndex: StaticSearchRecord[] = [];
  const headers: Record<string, string> = {
    'User-Agent': 'ruan-annotations-pages-builder',
    Accept: 'application/vnd.github+json',
  };
  if (GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
  }

  try {
    const treeUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/trees/${GITHUB_BRANCH}?recursive=1`;
    const resp = await fetchWithTimeout(treeUrl, { headers });
    if (!resp.ok) {
      throw new Error(`GitHub tree API returned ${resp.status}`);
    }
    const payload = (await resp.json()) as { tree?: GitTreeItem[] };
    if (!Array.isArray(payload.tree)) {
      throw new Error('Malformed GitHub tree payload');
    }

    manifest = buildManifestFromTree(payload.tree, GITHUB_REPO);
    const entries = getAllMarkdownEntries(manifest);
    const batchSize = 12;

    for (let i = 0; i < entries.length; i += batchSize) {
      const chunk = entries.slice(i, i + batchSize);
      const docs = await Promise.all(
        chunk.map(async (entry) => {
          const encodedPath = entry.path
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const rawUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${encodedPath}`;
          try {
            const rawResp = await fetchWithTimeout(rawUrl, {
              headers: { 'User-Agent': 'ruan-annotations-pages-builder' },
            });
            if (!rawResp.ok) return null;
            const rawText = await rawResp.text();
            if (Buffer.byteLength(rawText, 'utf8') > MAX_NOTE_BYTES) return null;
            return parseNoteDocument(entry.path, rawText, entry.sha256);
          } catch {
            return null;
          }
        })
      );

      for (const doc of docs) {
        if (!doc) continue;
        searchIndex.push({
          path: doc.path,
          name: doc.name,
          subject: doc.subject,
          sha256: doc.sha256,
          headings: doc.headings.map((h) => ({ text: h.text, slug: h.slug })),
          body: doc.body,
        });
      }
    }
    console.log(
      `Generated static vault snapshot: ${manifest.subject_count} subjects, ${searchIndex.length}/${entries.length} indexed notes.`
    );
  } catch (err) {
    console.warn(
      `Static snapshot fetch fell back to bundled vault (${err instanceof Error ? err.message : 'unknown error'}).`
    );
    manifest = {
      ...FALLBACK_MANIFEST,
      last_synced_at: new Date().toISOString(),
    };
    for (const entry of getAllMarkdownEntries(manifest)) {
      const raw = FALLBACK_NOTES[entry.path];
      if (!raw) continue;
      const doc = parseNoteDocument(entry.path, raw, entry.sha256);
      searchIndex.push({
        path: doc.path,
        name: doc.name,
        subject: doc.subject,
        sha256: doc.sha256,
        headings: doc.headings.map((h) => ({ text: h.text, slug: h.slug })),
        body: doc.body,
      });
    }
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest), 'utf-8');
  await fs.writeFile(path.join(OUT_DIR, 'search-index.json'), JSON.stringify(searchIndex), 'utf-8');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
