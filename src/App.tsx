import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Type,
  WifiOff,
} from 'lucide-react';
import { load as parseYaml } from 'js-yaml';
import type {
  FileEntry,
  NoteDocument,
  NoteFrontmatter,
  NoteHeading,
  SubjectEntry,
  SyncReport,
  VaultManifest,
} from './types/vault';
import { formatNoteTitle, getAllMarkdownEntries, slugifyHeading } from './utils/vaultLinks';
import {
  clearLocalVault,
  deleteCachedNotes,
  loadCachedManifest,
  loadCachedNote,
  loadLocalVault,
  saveCachedManifest,
  saveCachedNote,
  saveLocalVault,
} from './utils/offlineStore';
import { compileMarkdownAsync, getCompiledFromCache, makeNoteCacheKey } from './utils/markdownClient';
import { VaultSidebar } from './components/VaultSidebar';
import { MarkdownNoteView } from './components/MarkdownNoteView';

const SearchModal = lazy(() =>
  import('./components/SearchModal').then((m) => ({ default: m.SearchModal }))
);
const CheatsheetDrawer = lazy(() =>
  import('./components/CheatsheetDrawer').then((m) => ({ default: m.CheatsheetDrawer }))
);

const STORAGE_KEYS = {
  theme: 'ruan_theme',
  activePath: 'ruan_active_path',
  completed: 'ruan_completed_paths',
  bookmarks: 'ruan_bookmarked_paths',
  readerPrefs: 'ruan_reader_prefs',
};

interface ReaderPrefs {
  fontSize: '15px' | '16px' | '17.5px';
  mathScale: '1' | '1.12' | '1.26';
  width: 'focused' | 'wide';
}

const DEFAULT_READER_PREFS: ReaderPrefs = {
  fontSize: '16px',
  mathScale: '1.12',
  width: 'focused',
};

function readReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.readerPrefs);
    if (!raw) return DEFAULT_READER_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    return {
      fontSize:
        parsed.fontSize === '15px' || parsed.fontSize === '16px' || parsed.fontSize === '17.5px'
          ? parsed.fontSize
          : DEFAULT_READER_PREFS.fontSize,
      mathScale:
        parsed.mathScale === '1' || parsed.mathScale === '1.12' || parsed.mathScale === '1.26'
          ? parsed.mathScale
          : DEFAULT_READER_PREFS.mathScale,
      width: parsed.width === 'wide' ? 'wide' : 'focused',
    };
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

function readStringSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function fingerprintString(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `local-${str.length}-${(h >>> 0).toString(36)}`;
}

function parseLocalMarkdown(notePath: string, rawContent: string): NoteDocument {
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

  const headings: NoteHeading[] = [];
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) {
      const text = m[2]
        .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
        .replace(/\[\[([^\]]+)\]\]/g, '$1');
      headings.push({ level: m[1].length, text, slug: slugifyHeading(text) });
    }
  }

  const parts = notePath.split('/');
  const subject = parts.length > 1 ? parts[0] : null;
  const name = parts[parts.length - 1] || notePath;
  const words = body.trim().split(/\s+/).filter(Boolean).length;

  return {
    path: notePath,
    name,
    subject,
    sha256: fingerprintString(rawContent),
    content: rawContent,
    body,
    frontmatter,
    headings,
    wordCount: words,
    readingMinutes: Math.max(1, Math.round(words / 210)),
  };
}

export function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = localStorage.getItem(STORAGE_KEYS.theme);
    if (stored === 'dark' || stored === 'light') return stored === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [manifest, setManifest] = useState<VaultManifest | null>(null);
  const [activePath, setActivePath] = useState<string>(
    () =>
      localStorage.getItem(STORAGE_KEYS.activePath) ||
      'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md'
  );
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const [noteDoc, setNoteDoc] = useState<NoteDocument | null>(null);
  const [noteLoading, setNoteLoading] = useState(true);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [completedPaths, setCompletedPaths] = useState<Set<string>>(() =>
    readStringSet(STORAGE_KEYS.completed)
  );
  const [bookmarkedPaths, setBookmarkedPaths] = useState<Set<string>>(() =>
    readStringSet(STORAGE_KEYS.bookmarks)
  );

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [offlineCachingProgress, setOfflineCachingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const [cheatsheetDoc, setCheatsheetDoc] = useState<NoteDocument | null>(null);
  const [cheatsheetLoading, setCheatsheetLoading] = useState(false);

  const [localNotes, setLocalNotes] = useState<Map<string, string> | null>(null);
  const [localAssetUrls, setLocalAssetUrls] = useState<Record<string, string>>({});

  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(() => readReaderPrefs());
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [activeHeadingSlug, setActiveHeadingSlug] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [renderVersion, setRenderVersion] = useState(0);

  const readerScrollRef = useRef<HTMLDivElement>(null);
  const displayMenuRef = useRef<HTMLDivElement>(null);
  const localObjectUrlsRef = useRef<string[]>([]);
  const syncToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleNoteRendered = useCallback(() => {
    setRenderVersion((v) => v + 1);
  }, []);

  const flashSyncMessage = useCallback((message: string) => {
    if (syncToastTimerRef.current) {
      clearTimeout(syncToastTimerRef.current);
    }
    setSyncMessage(message);
    syncToastTimerRef.current = setTimeout(() => {
      syncToastTimerRef.current = null;
      setSyncMessage(null);
    }, 5000);
  }, []);

  const revokeLocalAssetUrls = useCallback(() => {
    for (const url of localObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    localObjectUrlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      revokeLocalAssetUrls();
      if (syncToastTimerRef.current) {
        clearTimeout(syncToastTimerRef.current);
      }
    };
  }, [revokeLocalAssetUrls]);

  // Online / Offline connectivity listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
  }, [isDark]);

  // Persist bookmarks & completion
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.completed, JSON.stringify(Array.from(completedPaths)));
  }, [completedPaths]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(Array.from(bookmarkedPaths)));
  }, [bookmarkedPaths]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activePath, activePath);
  }, [activePath]);

  // Sync reader typography & formula CSS custom properties
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--ruan-prose-size', readerPrefs.fontSize);
    root.style.setProperty('--ruan-math-scale', readerPrefs.mathScale);
    localStorage.setItem(STORAGE_KEYS.readerPrefs, JSON.stringify(readerPrefs));
  }, [readerPrefs]);

  // Close display popover on outside click
  useEffect(() => {
    if (!displayMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target as Node)) {
        setDisplayMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [displayMenuOpen]);

  // Cmd+K / Ctrl+K shortcut for search, Escape to close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setDisplayMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Hydrate manifest from IndexedDB immediately, then refresh from backend when online
  useEffect(() => {
    let cancelled = false;

    async function initManifest() {
      const savedLocal = await loadLocalVault();
      if (savedLocal && !cancelled) {
        setLocalNotes(savedLocal.notes);
        setManifest(savedLocal.manifest);
        return;
      }

      const cached = await loadCachedManifest();
      if (cached && !cancelled) {
        setManifest(cached);
      }

      if (!navigator.onLine) {
        if (!cached && !cancelled) {
          setNoteError('You are offline and no cached vault was found.');
        }
        return;
      }

      try {
        const resp = await fetch('/api/manifest');
        if (!resp.ok) throw new Error('Failed to load vault manifest');
        const data = (await resp.json()) as { manifest: VaultManifest };
        if (!cancelled) {
          setManifest(data.manifest);
          await saveCachedManifest(data.manifest);
        }
      } catch (err) {
        if (!cached && !cancelled) {
          setNoteError(err instanceof Error ? err.message : 'Unable to load vault manifest');
        }
      }
    }

    initManifest();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load active note using local vault -> IndexedDB cache -> network
  useEffect(() => {
    let cancelled = false;

    async function fetchActiveNote() {
      setNoteLoading(true);
      setNoteError(null);

      if (localNotes) {
        const raw = localNotes.get(activePath);
        if (raw !== undefined) {
          if (!cancelled) {
            setNoteDoc(parseLocalMarkdown(activePath, raw));
            setNoteLoading(false);
          }
          return;
        }
      }

      const manifestEntry = manifest
        ? getAllMarkdownEntries(manifest).find((e) => e.path === activePath)
        : undefined;
      const offlineCached = await loadCachedNote(activePath);

      if (
        offlineCached &&
        (!navigator.onLine || (manifestEntry && offlineCached.sha256 === manifestEntry.sha256))
      ) {
        if (!cancelled) {
          setNoteDoc(offlineCached);
          setNoteLoading(false);
        }
        return;
      }

      try {
        const resp = await fetch(`/api/note?path=${encodeURIComponent(activePath)}`);
        if (!resp.ok) {
          throw new Error(`Note not found (${activePath})`);
        }
        const doc = (await resp.json()) as NoteDocument;
        await saveCachedNote(doc);
        if (!cancelled) {
          setNoteDoc(doc);
        }
      } catch (err) {
        if (offlineCached && !cancelled) {
          setNoteDoc(offlineCached);
        } else if (!cancelled) {
          setNoteError(err instanceof Error ? err.message : 'Unable to load note');
          setNoteDoc(null);
        }
      } finally {
        if (!cancelled) setNoteLoading(false);
      }
    }

    fetchActiveNote();
    return () => {
      cancelled = true;
    };
  }, [activePath, localNotes, manifest]);

  // Scroll to heading anchor or top after note finishes async compilation
  useEffect(() => {
    if (noteLoading || !noteDoc) return;
    if (pendingAnchor) {
      const target = document.getElementById(pendingAnchor);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setPendingAnchor(null);
        return;
      }
      const timer = setTimeout(() => {
        const delayed = document.getElementById(pendingAnchor);
        if (delayed) {
          delayed.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setPendingAnchor(null);
      }, 220);
      return () => clearTimeout(timer);
    }
    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [noteLoading, noteDoc, pendingAnchor, renderVersion]);

  const currentSubject: SubjectEntry | null = useMemo(() => {
    if (!manifest || !activePath.includes('/')) return null;
    const subName = activePath.split('/')[0];
    return manifest.subjects.find((s) => s.name === subName) ?? null;
  }, [manifest, activePath]);

  // Load subject cheatsheet when drawer is open (supports offline IndexedDB cache)
  useEffect(() => {
    if (!cheatsheetOpen || !currentSubject?.cheatsheet) {
      return;
    }
    const csPath = currentSubject.cheatsheet.path;
    const csSha = currentSubject.cheatsheet.sha256;
    let cancelled = false;

    async function loadCheatSheet() {
      setCheatsheetLoading(true);
      if (localNotes && localNotes.has(csPath)) {
        if (!cancelled) {
          setCheatsheetDoc(parseLocalMarkdown(csPath, localNotes.get(csPath)!));
          setCheatsheetLoading(false);
        }
        return;
      }

      const cached = await loadCachedNote(csPath);
      if (cached && (!navigator.onLine || cached.sha256 === csSha)) {
        if (!cancelled) {
          setCheatsheetDoc(cached);
          setCheatsheetLoading(false);
        }
        return;
      }

      try {
        const resp = await fetch(`/api/note?path=${encodeURIComponent(csPath)}`);
        if (resp.ok) {
          const doc = (await resp.json()) as NoteDocument;
          await saveCachedNote(doc);
          if (!cancelled) setCheatsheetDoc(doc);
        } else if (cached && !cancelled) {
          setCheatsheetDoc(cached);
        }
      } finally {
        if (!cancelled) setCheatsheetLoading(false);
      }
    }

    loadCheatSheet();
    return () => {
      cancelled = true;
    };
  }, [cheatsheetOpen, currentSubject, localNotes]);

  const navigateToNote = useCallback((path: string, headingSlug?: string) => {
    setActivePath(path);
    setPendingAnchor(headingSlug ?? null);
  }, []);

  const handleSyncVault = async () => {
    setSyncing(true);
    setSyncMessage(null);
    revokeLocalAssetUrls();
    setLocalAssetUrls({});
    setLocalNotes(null);
    await clearLocalVault();

    try {
      const resp = await fetch('/api/sync', { method: 'POST' });
      if (!resp.ok) throw new Error('Sync failed');
      const report = (await resp.json()) as SyncReport;
      setManifest(report.manifest);
      await saveCachedManifest(report.manifest);
      await deleteCachedNotes([...report.updatedFiles, ...report.removedFiles]);
      const changed = report.updatedFiles.length + report.addedFiles.length;
      flashSyncMessage(
        changed > 0
          ? `Synced ${report.totalFiles} files (${changed} updated)`
          : `Up to date (${report.totalFiles} files checked)`
      );
    } catch {
      flashSyncMessage('Sync unavailable — using offline cache');
    } finally {
      setSyncing(false);
    }
  };

  const handleCloseMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const handleCacheAllOffline = useCallback(async () => {
    if (!manifest || offlineCachingProgress) return;
    const entries = getAllMarkdownEntries(manifest);
    setOfflineCachingProgress({ done: 0, total: entries.length });

    let done = 0;
    const batchSize = 8;
    try {
      for (let i = 0; i < entries.length; i += batchSize) {
        const chunk = entries.slice(i, i + batchSize);
        await Promise.all(
          chunk.map(async (entry) => {
            const existing = await loadCachedNote(entry.path);
            if (existing && existing.sha256 === entry.sha256) {
              return;
            }
            const resp = await fetch(`/api/note?path=${encodeURIComponent(entry.path)}`);
            if (resp.ok) {
              const doc = (await resp.json()) as NoteDocument;
              await saveCachedNote(doc);
            }
          })
        );
        done += chunk.length;
        setOfflineCachingProgress({ done: Math.min(done, entries.length), total: entries.length });
      }
      flashSyncMessage(`Saved ${entries.length} notes for offline reading`);
    } catch {
      flashSyncMessage('Offline caching paused — check connection');
    } finally {
      setOfflineCachingProgress(null);
    }
  }, [manifest, offlineCachingProgress, flashSyncMessage]);

  const handleImportLocalFolder = useCallback(async (files: FileList) => {
    revokeLocalAssetUrls();

    const mdMap = new Map<string, string>();
    const assetsMap: Record<string, string> = {};
    const createdUrls: string[] = [];
    const subjectBuckets = new Map<
      string,
      {
        index: FileEntry | null;
        cheatsheet: FileEntry | null;
        chapters: FileEntry[];
        other_notes: FileEntry[];
        assets: FileEntry[];
      }
    >();
    const rootDocs: FileEntry[] = [];

    const fileArray = Array.from(files);
    const firstRel = fileArray[0]?.webkitRelativePath || '';
    const rootPrefix = firstRel.includes('/') ? firstRel.split('/')[0] + '/' : '';

    for (const file of fileArray) {
      const rawRel = file.webkitRelativePath || file.name;
      const relPath = rawRel.startsWith(rootPrefix) ? rawRel.slice(rootPrefix.length) : rawRel;
      const parts = relPath.split('/');
      if (parts.some((p) => p.startsWith('.'))) continue;

      const entry: FileEntry = {
        path: relPath,
        name: file.name,
        size_bytes: file.size,
        sha256: `local-${file.lastModified}`,
      };

      if (file.name.endsWith('.md')) {
        const text = await file.text();
        mdMap.set(relPath, text);
        if (parts.length === 1) {
          rootDocs.push(entry);
        } else {
          const subjectName = parts[0];
          if (!subjectBuckets.has(subjectName)) {
            subjectBuckets.set(subjectName, {
              index: null,
              cheatsheet: null,
              chapters: [],
              other_notes: [],
              assets: [],
            });
          }
          const b = subjectBuckets.get(subjectName)!;
          if (parts.length === 2) {
            if (file.name === 'INDEX.md') b.index = entry;
            else if (file.name === 'CHEATSHEET.md') b.cheatsheet = entry;
            else if (/^\d/.test(file.name)) b.chapters.push(entry);
            else b.other_notes.push(entry);
          }
        }
      } else if (/\.(png|jpe?g|svg|webp)$/i.test(file.name)) {
        const objUrl = URL.createObjectURL(file);
        createdUrls.push(objUrl);
        assetsMap[relPath] = objUrl;
        if (parts.length >= 3 && parts[1] === 'assets') {
          const subjectName = parts[0];
          if (!subjectBuckets.has(subjectName)) {
            subjectBuckets.set(subjectName, {
              index: null,
              cheatsheet: null,
              chapters: [],
              other_notes: [],
              assets: [],
            });
          }
          subjectBuckets.get(subjectName)!.assets.push(entry);
        }
      }
    }

    localObjectUrlsRef.current = createdUrls;

    const subjects: SubjectEntry[] = Array.from(subjectBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, b]) => {
        b.chapters.sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
        b.other_notes.sort((x, y) => x.name.localeCompare(y.name));
        return { name, ...b };
      });

    const localManifest: VaultManifest = {
      vault_name: rootPrefix.replace(/\/$/, '') || 'Local Vault',
      subject_count: subjects.length,
      total_chapters: subjects.reduce((sum, s) => sum + s.chapters.length, 0),
      total_assets: subjects.reduce((sum, s) => sum + s.assets.length, 0),
      root_docs: rootDocs,
      subjects,
      source: 'local',
      last_synced_at: new Date().toISOString(),
    };

    setLocalNotes(mdMap);
    setLocalAssetUrls(assetsMap);
    setManifest(localManifest);
    await saveLocalVault(localManifest, mdMap);

    const firstNote =
      subjects[0]?.chapters[0]?.path || subjects[0]?.index?.path || rootDocs[0]?.path;
    if (firstNote) {
      setActivePath(firstNote);
    }
    flashSyncMessage(`Loaded local vault (${mdMap.size} notes)`);
  }, [revokeLocalAssetUrls, flashSyncMessage]);

  const { prevChapter, nextChapter } = useMemo(() => {
    if (!currentSubject) return { prevChapter: null, nextChapter: null };
    const idx = currentSubject.chapters.findIndex((c) => c.path === activePath);
    if (idx === -1) return { prevChapter: null, nextChapter: null };
    return {
      prevChapter: idx > 0 ? currentSubject.chapters[idx - 1] : null,
      nextChapter: idx < currentSubject.chapters.length - 1 ? currentSubject.chapters[idx + 1] : null,
    };
  }, [currentSubject, activePath]);

  // Idle prefetch & off-thread pre-compile for adjacent chapters and subject cheatsheet
  useEffect(() => {
    if (noteLoading || !noteDoc) return;
    const targets = [
      nextChapter?.path,
      prevChapter?.path,
      currentSubject?.cheatsheet?.path,
    ].filter((p): p is string => Boolean(p && p !== activePath));

    if (targets.length === 0) return;

    let cancelled = false;
    const runPrefetch = async () => {
      for (const targetPath of targets) {
        if (cancelled) return;
        try {
          if (localNotes) {
            const raw = localNotes.get(targetPath);
            if (raw !== undefined) {
              const parsed = parseLocalMarkdown(targetPath, raw);
              if (!getCompiledFromCache(makeNoteCacheKey(parsed.path, parsed.sha256))) {
                await compileMarkdownAsync(parsed.body, parsed.path, parsed.sha256);
              }
            }
            continue;
          }

          let doc = await loadCachedNote(targetPath);
          if (!doc && navigator.onLine) {
            const resp = await fetch(`/api/note?path=${encodeURIComponent(targetPath)}`);
            if (resp.ok) {
              doc = (await resp.json()) as NoteDocument;
              await saveCachedNote(doc);
            }
          }
          if (doc && !cancelled && !getCompiledFromCache(makeNoteCacheKey(doc.path, doc.sha256))) {
            await compileMarkdownAsync(doc.body, doc.path, doc.sha256);
          }
        } catch {
          // Best-effort idle prefetch
        }
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => {
        void runPrefetch();
      }, { timeout: 1500 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timer = setTimeout(() => {
      void runPrefetch();
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [noteLoading, noteDoc, activePath, nextChapter, prevChapter, currentSubject, localNotes]);

  const isCompleted = completedPaths.has(activePath);
  const isBookmarked = bookmarkedPaths.has(activePath);

  const toggleCompleted = () => {
    setCompletedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(activePath)) next.delete(activePath);
      else next.add(activePath);
      return next;
    });
  };

  const toggleBookmarked = () => {
    setBookmarkedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(activePath)) next.delete(activePath);
      else next.add(activePath);
      return next;
    });
  };

  const tocHeadings = useMemo(
    () => (noteDoc?.headings ?? []).filter((h) => h.level >= 2 && h.level <= 3),
    [noteDoc]
  );

  // Keyboard Alt+ArrowLeft / Alt+ArrowRight navigation between chapters
  useEffect(() => {
    const onKeyNav = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowLeft' && prevChapter) {
        e.preventDefault();
        navigateToNote(prevChapter.path);
      } else if (e.key === 'ArrowRight' && nextChapter) {
        e.preventDefault();
        navigateToNote(nextChapter.path);
      }
    };
    window.addEventListener('keydown', onKeyNav);
    return () => window.removeEventListener('keydown', onKeyNav);
  }, [prevChapter, nextChapter, navigateToNote]);

  // Track active TOC section & scroll-to-top visibility
  useEffect(() => {
    const scroller = readerScrollRef.current;
    if (!scroller) return;

    const onScroll = () => {
      setShowScrollTop(scroller.scrollTop > 480);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (tocHeadings.length === 0 || noteLoading) {
      setActiveHeadingSlug(null);
      return () => scroller.removeEventListener('scroll', onScroll);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveHeadingSlug(visible[0].target.id);
        }
      },
      {
        root: scroller,
        rootMargin: '-12% 0px -72% 0px',
        threshold: 0,
      }
    );

    const timer = setTimeout(() => {
      for (const h of tocHeadings) {
        const el = document.getElementById(h.slug);
        if (el) observer.observe(el);
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [tocHeadings, noteLoading, activePath]);

  return (
    <div className="h-screen w-full overflow-hidden flex bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <VaultSidebar
        manifest={manifest}
        activePath={activePath}
        completedPaths={completedPaths}
        bookmarkedPaths={bookmarkedPaths}
        openOnMobile={mobileSidebarOpen}
        offlineCachingProgress={offlineCachingProgress}
        isLocalVault={localNotes !== null}
        onCloseMobile={handleCloseMobileSidebar}
        onSelectNote={navigateToNote}
        onImportLocalFolder={handleImportLocalFolder}
        onCacheAllOffline={handleCacheAllOffline}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0">
              <button
                type="button"
                onClick={() => {
                  const fallbackRoot =
                    manifest?.root_docs.find((d) => d.name === 'README.md')?.path ||
                    manifest?.root_docs[0]?.path ||
                    manifest?.subjects[0]?.chapters[0]?.path ||
                    'README.md';
                  navigateToNote(fallbackRoot);
                }}
                className="hidden sm:inline text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                {manifest?.vault_name || 'Ruan-Annotations'}
              </button>
              {currentSubject && (
                <>
                  <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentSubject.index) navigateToNote(currentSubject.index.path);
                    }}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white truncate max-w-[160px] sm:max-w-[220px]"
                  >
                    {currentSubject.name}
                  </button>
                </>
              )}
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {formatNoteTitle(activePath.split('/').pop() || activePath)}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}

            {syncMessage && (
              <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {syncMessage}
              </span>
            )}

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-slate-400 dark:text-slate-500">
                ⌘K
              </kbd>
            </button>

            {currentSubject?.cheatsheet && (
              <button
                type="button"
                onClick={() => setCheatsheetOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  cheatsheetOpen
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cheat Sheet</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSyncVault}
              disabled={syncing || !isOnline}
              title={isOnline ? 'Sync vault with GitHub via SHA diff' : 'Offline — sync disabled'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{syncing ? 'Syncing' : 'Sync'}</span>
            </button>

            <div ref={displayMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setDisplayMenuOpen((prev) => !prev)}
                aria-label="Reading display and formula scale"
                aria-expanded={displayMenuOpen}
                title="Adjust text & formula scale"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  displayMenuOpen
                    ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                <Type className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Aa</span>
              </button>

              {displayMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-lg border border-slate-200 bg-white p-3.5 shadow-lg z-40 dark:border-slate-800 dark:bg-slate-900">
                  <div className="space-y-3.5">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Formula Scale
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800/80">
                        {(
                          [
                            ['1', '100%'],
                            ['1.12', '112%'],
                            ['1.26', '126%'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setReaderPrefs((p) => ({ ...p, mathScale: val }))}
                            className={`rounded py-1 text-xs font-medium transition-colors cursor-pointer ${
                              readerPrefs.mathScale === val
                                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Text Size
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800/80">
                        {(
                          [
                            ['15px', 'Compact'],
                            ['16px', 'Default'],
                            ['17.5px', 'Large'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setReaderPrefs((p) => ({ ...p, fontSize: val }))}
                            className={`rounded py-1 text-xs font-medium transition-colors cursor-pointer ${
                              readerPrefs.fontSize === val
                                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Column Width
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800/80">
                        {(
                          [
                            ['focused', 'Focused'],
                            ['wide', 'Wide'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setReaderPrefs((p) => ({ ...p, width: val }))}
                            className={`rounded py-1 text-xs font-medium transition-colors cursor-pointer ${
                              readerPrefs.width === val
                                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex relative">
          <div ref={readerScrollRef} className="flex-1 min-w-0 overflow-y-auto">
            <div
              className={`mx-auto px-5 sm:px-10 py-8 flex gap-10 ${
                readerPrefs.width === 'wide' ? 'max-w-[1320px]' : 'max-w-[1140px]'
              }`}
            >
              <article
                className={`min-w-0 flex-1 ${
                  readerPrefs.width === 'wide' ? 'max-w-[96ch]' : 'max-w-[76ch]'
                }`}
              >
                {noteLoading ? (
                  <div className="space-y-4 py-4">
                    <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                    <div className="h-9 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                    <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
                    <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
                    <div className="h-40 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
                  </div>
                ) : noteError ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-900/50">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Unable to load note
                    </h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{noteError}</p>
                    <button
                      type="button"
                      onClick={() => navigateToNote('README.md')}
                      className="mt-4 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                    >
                      Return to Vault Overview
                    </button>
                  </div>
                ) : noteDoc ? (
                  <>
                    <div className="mb-6 pb-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{noteDoc.subject || 'Vault Root'}</span>
                        {noteDoc.frontmatter.topic !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Topic {String(noteDoc.frontmatter.topic)}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{noteDoc.readingMinutes} min read</span>
                        <span aria-hidden="true">·</span>
                        <span>{noteDoc.wordCount.toLocaleString()} words</span>
                        {typeof noteDoc.frontmatter.status === 'string' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{noteDoc.frontmatter.status}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={toggleBookmarked}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            isBookmarked
                              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                          <span>{isBookmarked ? 'Saved' : 'Bookmark'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={toggleCompleted}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            isCompleted
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>{isCompleted ? 'Studied' : 'Mark Studied'}</span>
                        </button>
                      </div>
                    </div>

                    <MarkdownNoteView
                      body={noteDoc.body}
                      currentPath={noteDoc.path}
                      sha256={noteDoc.sha256}
                      manifest={manifest}
                      isDark={isDark}
                      localAssetUrls={localAssetUrls}
                      onNavigateNote={navigateToNote}
                      onRendered={handleNoteRendered}
                    />

                    {(prevChapter || nextChapter) && (
                      <div className="mt-12 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        {prevChapter ? (
                          <button
                            type="button"
                            onClick={() => navigateToNote(prevChapter.path)}
                            className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-3 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                          >
                            <ChevronLeft className="h-4 w-4 text-slate-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Previous Chapter
                              </div>
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {formatNoteTitle(prevChapter.name)}
                              </div>
                            </div>
                          </button>
                        ) : (
                          <div />
                        )}

                        {nextChapter && (
                          <button
                            type="button"
                            onClick={() => navigateToNote(nextChapter.path)}
                            className="flex items-center justify-end gap-2 rounded-lg border border-slate-200 px-4 py-3 text-right hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Next Chapter
                              </div>
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {formatNoteTitle(nextChapter.name)}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : null}
              </article>

              {tocHeadings.length > 0 && !cheatsheetOpen && (
                <aside className="hidden xl:block w-[220px] shrink-0">
                  <div className="sticky top-6 max-h-[calc(100vh-7rem)] overflow-y-auto pr-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
                      On This Page
                    </div>
                    <ul className="space-y-1.5 border-l border-slate-200 dark:border-slate-800 pl-3 text-xs">
                      {tocHeadings.map((h, idx) => {
                        const isActive = activeHeadingSlug === h.slug;
                        return (
                          <li key={`${h.slug}-${idx}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveHeadingSlug(h.slug);
                                const el = document.getElementById(h.slug);
                                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }}
                              className={`block w-full text-left leading-snug transition-colors cursor-pointer ${
                                h.level === 3 ? 'pl-2.5' : 'font-medium'
                              } ${
                                isActive
                                  ? 'text-sky-700 dark:text-sky-400 font-semibold'
                                  : h.level === 3
                                    ? 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                                    : 'text-slate-700 hover:text-sky-700 dark:text-slate-300 dark:hover:text-sky-400'
                              }`}
                            >
                              {h.text}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </aside>
              )}
            </div>
          </div>

          {showScrollTop && !cheatsheetOpen && (
            <button
              type="button"
              onClick={() => readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Back to top"
              title="Back to top"
              className="fixed bottom-5 right-6 z-20 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              <span>Top</span>
            </button>
          )}

          {cheatsheetOpen && (
            <Suspense fallback={null}>
              <CheatsheetDrawer
                open={cheatsheetOpen}
                subjectName={currentSubject?.name || ''}
                doc={cheatsheetDoc}
                loading={cheatsheetLoading}
                manifest={manifest}
                isDark={isDark}
                localAssetUrls={localAssetUrls}
                onClose={() => setCheatsheetOpen(false)}
                onOpenFullPage={(path) => {
                  setCheatsheetOpen(false);
                  navigateToNote(path);
                }}
                onNavigateNote={(path, headingSlug) => navigateToNote(path, headingSlug)}
              />
            </Suspense>
          )}
        </div>
      </div>

      {searchOpen && (
        <Suspense fallback={null}>
          <SearchModal
            open={searchOpen}
            manifest={manifest}
            localNotes={localNotes}
            onClose={() => setSearchOpen(false)}
            onSelectHit={(path, headingSlug) => navigateToNote(path, headingSlug)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
