import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Menu,
  Printer,
  Search,
  Settings,
  Sparkles,
  Type,
} from 'lucide-react';
import type {
  NoteDocument,
  ReaderPrefs,
  SubjectEntry,
  ThemeMode,
  VaultManifest,
} from './types/vault';
import { formatHeadingDisplayText, formatNoteTitle } from './utils/vaultLinks';
import { ensureBackgroundSearchIndex, fetchManifest, fetchNote, syncVault } from './utils/vaultClient';
import {
  clearCompiledCache,
  compileMarkdownAsync,
  getCompiledFromCache,
  makeNoteCacheKey,
} from './utils/markdownClient';
import { clearMermaidSvgCache } from './components/MermaidDiagram';
import { VaultSidebar } from './components/VaultSidebar';
import { MarkdownNoteView } from './components/MarkdownNoteView';
import { SiteHome } from './components/SiteHome';

const SearchModal = lazy(() =>
  import('./components/SearchModal').then((m) => ({ default: m.SearchModal }))
);
const CheatsheetDrawer = lazy(() =>
  import('./components/CheatsheetDrawer').then((m) => ({ default: m.CheatsheetDrawer }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);

const STORAGE_KEYS = {
  theme: 'ruan_theme',
  activePath: 'ruan_active_path',
  recent: 'ruan_recent_paths',
  completed: 'ruan_completed_paths',
  bookmarks: 'ruan_bookmarked_paths',
  readerPrefs: 'ruan_reader_prefs',
};

const VALID_THEMES: ReadonlySet<string> = new Set(['light', 'sepia', 'dark', 'amoled']);

const THEME_META_COLORS: Record<ThemeMode, string> = {
  light: '#ffffff',
  sepia: '#fbf5e6',
  dark: '#0b0b0c',
  amoled: '#000000',
};

const DEFAULT_READER_PREFS: ReaderPrefs = {
  fontSize: '16px',
  mathScale: '1.12',
  width: 'focused',
  lineHeight: 'normal',
};

function readInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.theme);
    if (stored && VALID_THEMES.has(stored)) {
      return stored as ThemeMode;
    }
  } catch {
    // Ignore storage errors
  }
  return 'amoled';
}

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
      lineHeight: parsed.lineHeight === 'relaxed' ? 'relaxed' : 'normal',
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

function readRecentPaths(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.recent);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean).slice(0, 6) : [];
  } catch {
    return [];
  }
}

function readInitialRoute(): { view: 'home' | 'reader'; hashPath: string | null } {
  try {
    const hash = window.location.hash || '';
    if (hash.startsWith('#/read/')) {
      const decoded = decodeURIComponent(hash.slice('#/read/'.length));
      if (decoded) {
        return { view: 'reader', hashPath: decoded };
      }
    }
  } catch {
    // Ignore malformed hash
  }
  return { view: 'home', hashPath: null };
}

export function App() {
  const initialRoute = useMemo(() => readInitialRoute(), []);
  const [view, setView] = useState<'home' | 'reader'>(initialRoute.view);
  const [theme, setTheme] = useState<ThemeMode>(() => readInitialTheme());
  const isDark = theme === 'dark' || theme === 'amoled';

  const [manifest, setManifest] = useState<VaultManifest | null>(null);
  const [activePath, setActivePath] = useState<string>(
    () =>
      initialRoute.hashPath ||
      localStorage.getItem(STORAGE_KEYS.activePath) ||
      'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md'
  );
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const [noteDoc, setNoteDoc] = useState<NoteDocument | null>(null);
  const [noteLoading, setNoteLoading] = useState(true);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [recentPaths, setRecentPaths] = useState<string[]>(() => readRecentPaths());
  const [completedPaths, setCompletedPaths] = useState<Set<string>>(() =>
    readStringSet(STORAGE_KEYS.completed)
  );
  const [bookmarkedPaths, setBookmarkedPaths] = useState<Set<string>>(() =>
    readStringSet(STORAGE_KEYS.bookmarks)
  );

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const [cheatsheetDoc, setCheatsheetDoc] = useState<NoteDocument | null>(null);
  const [cheatsheetLoading, setCheatsheetLoading] = useState(false);

  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(() => readReaderPrefs());
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [activeHeadingSlug, setActiveHeadingSlug] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [renderVersion, setRenderVersion] = useState(0);

  const readerScrollRef = useRef<HTMLDivElement>(null);
  const displayMenuRef = useRef<HTMLDivElement>(null);
  const syncToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionNoteCacheRef = useRef<Map<string, NoteDocument>>(new Map());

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

  useEffect(() => {
    return () => {
      if (syncToastTimerRef.current) {
        clearTimeout(syncToastTimerRef.current);
      }
    };
  }, []);

  // Sync data-theme, dark class, and browser theme-color on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, theme);

    let metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement('meta');
      metaTheme.name = 'theme-color';
      document.head.appendChild(metaTheme);
    }
    metaTheme.content = THEME_META_COLORS[theme];
  }, [theme, isDark]);

  // Persist bookmarks, completion & active path in browser storage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.completed, JSON.stringify(Array.from(completedPaths)));
  }, [completedPaths]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(Array.from(bookmarkedPaths)));
  }, [bookmarkedPaths]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activePath, activePath);
  }, [activePath]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(recentPaths));
  }, [recentPaths]);

  // Keep browser Back/Forward hash navigation synced between Website Home and Reader
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash || '';
      if (hash.startsWith('#/read/')) {
        try {
          const decoded = decodeURIComponent(hash.slice('#/read/'.length));
          if (decoded) {
            setActivePath(decoded);
            setView('reader');
            return;
          }
        } catch {
          // Ignore malformed URI
        }
      } else if (hash === '' || hash === '#' || hash === '#/') {
        setView('home');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Sync reader typography & formula CSS custom properties
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--ruan-prose-size', readerPrefs.fontSize);
    root.style.setProperty('--ruan-math-scale', readerPrefs.mathScale);
    root.style.setProperty(
      '--ruan-prose-leading',
      readerPrefs.lineHeight === 'relaxed' ? '1.94' : '1.76'
    );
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

  // Cmd+K / Ctrl+K for search, Cmd+, / Ctrl+, for settings, Escape to close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSettingsOpen(false);
        setSearchInitialQuery(undefined);
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSearchOpen(false);
        setDisplayMenuOpen(false);
        setSettingsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSettingsOpen(false);
        setDisplayMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load vault manifest
  useEffect(() => {
    let cancelled = false;

    async function initManifest() {
      try {
        const nextManifest = await fetchManifest();
        if (!cancelled) {
          setManifest(nextManifest);
        }
      } catch (err) {
        if (!cancelled) {
          setNoteError(err instanceof Error ? err.message : 'Unable to load library catalog');
        }
      }
    }

    void initManifest();
    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically load full-text search index in idle background once manifest is ready
  useEffect(() => {
    if (!manifest) return;
    let cancelled = false;
    const startBgIndex = () => {
      if (!cancelled) {
        void ensureBackgroundSearchIndex(manifest);
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(startBgIndex, { timeout: 1800 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timer = setTimeout(startBgIndex, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [manifest]);

  // Load active note when in Reader mode
  useEffect(() => {
    if (view !== 'reader') return;
    let cancelled = false;

    async function fetchActiveNote() {
      setNoteLoading(true);
      setNoteError(null);

      const memCached = sessionNoteCacheRef.current.get(activePath);
      if (memCached) {
        setNoteDoc(memCached);
        setNoteLoading(false);
        return;
      }

      try {
        const doc = await fetchNote(activePath, manifest);
        sessionNoteCacheRef.current.set(activePath, doc);
        if (!cancelled) {
          setNoteDoc(doc);
        }
      } catch (err) {
        if (!cancelled) {
          setNoteError(err instanceof Error ? err.message : 'Unable to load note');
          setNoteDoc(null);
        }
      } finally {
        if (!cancelled) setNoteLoading(false);
      }
    }

    void fetchActiveNote();
    return () => {
      cancelled = true;
    };
  }, [view, activePath, manifest]);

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

  // Close and clear cheatsheet drawer when switching to a subject/note without a cheatsheet
  useEffect(() => {
    if (!currentSubject?.cheatsheet) {
      setCheatsheetOpen(false);
      setCheatsheetDoc(null);
    }
  }, [currentSubject]);

  // Load subject cheatsheet when drawer is open
  useEffect(() => {
    if (!cheatsheetOpen || !currentSubject?.cheatsheet) {
      return;
    }
    const csPath = currentSubject.cheatsheet.path;
    let cancelled = false;

    async function loadCheatSheet() {
      setCheatsheetLoading(true);
      const memCached = sessionNoteCacheRef.current.get(csPath);
      if (memCached) {
        setCheatsheetDoc(memCached);
        setCheatsheetLoading(false);
        return;
      }

      try {
        const doc = await fetchNote(csPath, manifest);
        sessionNoteCacheRef.current.set(csPath, doc);
        if (!cancelled) setCheatsheetDoc(doc);
      } finally {
        if (!cancelled) setCheatsheetLoading(false);
      }
    }

    void loadCheatSheet();
    return () => {
      cancelled = true;
    };
  }, [cheatsheetOpen, currentSubject, manifest]);

  const navigateToNote = useCallback((path: string, headingSlug?: string) => {
    setActivePath(path);
    setRecentPaths((prev) => [path, ...prev.filter((p) => p !== path)].slice(0, 6));
    setPendingAnchor(headingSlug ?? null);
    setView('reader');
    const nextHash = `#/read/${encodeURIComponent(path)}`;
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash);
    }
  }, []);

  const navigateHome = useCallback(() => {
    setCheatsheetOpen(false);
    setDisplayMenuOpen(false);
    setView('home');
    if (window.location.hash.startsWith('#/read/')) {
      window.history.pushState(null, '', '#/');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleOpenReader = useCallback(
    (path?: string, headingSlug?: string) => {
      navigateToNote(path || activePath, headingSlug);
    },
    [activePath, navigateToNote]
  );

  const handleOpenSearch = useCallback((initialQuery?: string) => {
    setSearchInitialQuery(initialQuery);
    setSearchOpen(true);
  }, []);

  const handleSyncVault = async () => {
    setSyncing(true);
    setSyncMessage(null);
    setCheatsheetDoc(null);

    try {
      const report = await syncVault(manifest);
      for (const changedPath of [...report.updatedFiles, ...report.removedFiles]) {
        sessionNoteCacheRef.current.delete(changedPath);
      }
      if (report.updatedFiles.length > 0 || report.removedFiles.length > 0) {
        clearCompiledCache();
        clearMermaidSvgCache();
      }
      setManifest(report.manifest);
      const changed = report.updatedFiles.length + report.addedFiles.length;
      flashSyncMessage(
        changed > 0
          ? `Synced ${report.totalFiles} files (${changed} updated)`
          : `Up to date (${report.totalFiles} files checked)`
      );
    } catch {
      flashSyncMessage('Unable to sync with GitHub right now.');
    } finally {
      setSyncing(false);
    }
  };

  const handleCloseMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const handleResetProgress = useCallback(() => {
    setBookmarkedPaths(new Set());
    setCompletedPaths(new Set());
  }, []);

  const handleOpenSettings = useCallback(() => {
    setDisplayMenuOpen(false);
    setSettingsOpen(true);
  }, []);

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
    if (view !== 'reader' || noteLoading || !noteDoc) return;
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
          let doc = sessionNoteCacheRef.current.get(targetPath);
          if (!doc) {
            doc = await fetchNote(targetPath, manifest);
            sessionNoteCacheRef.current.set(targetPath, doc);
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
      const idleId = win.requestIdleCallback(
        () => {
          void runPrefetch();
        },
        { timeout: 1500 }
      );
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
  }, [view, noteLoading, noteDoc, activePath, nextChapter, prevChapter, currentSubject]);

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

  const toggleBookmarked = useCallback(
    (targetPath?: string) => {
      const pathToToggle = targetPath || activePath;
      setBookmarkedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(pathToToggle)) next.delete(pathToToggle);
        else next.add(pathToToggle);
        return next;
      });
    },
    [activePath]
  );

  const tocHeadings = useMemo(
    () => (noteDoc?.headings ?? []).filter((h) => h.level >= 2 && h.level <= 3),
    [noteDoc]
  );

  // Keyboard Alt+ArrowLeft / Alt+ArrowRight navigation between chapters
  useEffect(() => {
    if (view !== 'reader') return;
    const onKeyNav = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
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
  }, [view, prevChapter, nextChapter, navigateToNote]);

  // Track active TOC section & scroll-to-top visibility
  useEffect(() => {
    if (view !== 'reader') return;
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
    }, 50);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [view, tocHeadings, noteLoading, activePath, renderVersion]);

  const sharedOverlays = (
    <>
      {searchOpen && (
        <Suspense fallback={null}>
          <SearchModal
            open={searchOpen}
            initialQuery={searchInitialQuery}
            manifest={manifest}
            onClose={() => {
              setSearchOpen(false);
              setSearchInitialQuery(undefined);
            }}
            onSelectHit={(path, headingSlug) => navigateToNote(path, headingSlug)}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            theme={theme}
            readerPrefs={readerPrefs}
            manifest={manifest}
            syncing={syncing}
            syncMessage={syncMessage}
            bookmarksCount={bookmarkedPaths.size}
            completedCount={completedPaths.size}
            onClose={() => setSettingsOpen(false)}
            onSelectTheme={setTheme}
            onUpdateReaderPrefs={setReaderPrefs}
            onResetReaderPrefs={() => setReaderPrefs(DEFAULT_READER_PREFS)}
            onSyncVault={handleSyncVault}
            onResetProgress={handleResetProgress}
          />
        </Suspense>
      )}
    </>
  );

  if (view === 'home') {
    return (
      <>
        <SiteHome
          manifest={manifest}
          activePath={activePath}
          recentPaths={recentPaths}
          completedPaths={completedPaths}
          bookmarkedPaths={bookmarkedPaths}
          onOpenReader={handleOpenReader}
          onOpenSearch={handleOpenSearch}
          onOpenSettings={handleOpenSettings}
          onToggleBookmark={(p) => toggleBookmarked(p)}
        />
        {sharedOverlays}
      </>
    );
  }

  return (
    <div className="h-screen w-full overflow-hidden flex ruan-canvas">
      <VaultSidebar
        manifest={manifest}
        activePath={activePath}
        completedPaths={completedPaths}
        bookmarkedPaths={bookmarkedPaths}
        openOnMobile={mobileSidebarOpen}
        onCloseMobile={handleCloseMobileSidebar}
        onSelectNote={navigateToNote}
        onOpenSettings={handleOpenSettings}
        onGoHome={navigateHome}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <header className="ruan-no-print h-14 shrink-0 border-b ruan-border ruan-canvas px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 rounded-md ruan-text-muted ruan-hover cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0"
            >
              <button
                type="button"
                onClick={navigateHome}
                className="hidden sm:inline ruan-text-muted hover:opacity-80 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Home
              </button>
              {currentSubject && (
                <>
                  <span className="hidden sm:inline ruan-text-subtle">/</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentSubject.index) navigateToNote(currentSubject.index.path);
                    }}
                    className="ruan-text-muted hover:opacity-80 truncate max-w-[160px] sm:max-w-[220px] cursor-pointer"
                  >
                    {currentSubject.name}
                  </button>
                </>
              )}
              <span className="ruan-text-subtle">/</span>
              <span className="font-medium ruan-text-heading truncate">
                {formatNoteTitle(activePath.split('/').pop() || activePath)}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenSearch()}
              className="inline-flex items-center gap-2 rounded-md px-2 sm:px-2.5 py-1.5 text-xs ruan-btn whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline font-mono text-[10px] ruan-text-subtle">⌘K</kbd>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Print or save PDF"
              title="Print or save chapter as PDF"
              className="inline-flex items-center gap-1.5 rounded-md px-2 sm:px-2.5 py-1.5 text-xs ruan-btn whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Print</span>
            </button>

            {currentSubject?.cheatsheet && (
              <button
                type="button"
                onClick={() => setCheatsheetOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  cheatsheetOpen ? 'ruan-btn-active' : 'ruan-btn'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cheat Sheet</span>
              </button>
            )}

            <div ref={displayMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setDisplayMenuOpen((prev) => !prev)}
                aria-label="Theme, reading display, and formula scale"
                aria-expanded={displayMenuOpen}
                title="Adjust theme, text & formula scale"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  displayMenuOpen ? 'ruan-btn-active' : 'ruan-btn'
                }`}
              >
                <Type className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Aa</span>
              </button>

              {displayMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-lg border ruan-border ruan-surface p-3.5 shadow-lg z-40">
                  <div className="space-y-3.5">
                    <div>
                      <div className="text-[11px] font-semibold ruan-text-muted mb-1.5">Theme</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['light', 'Light', '#ffffff', '#d4d4d8'],
                            ['sepia', 'Warm Read', '#fbf5e6', '#d6c59e'],
                            ['dark', 'Charcoal Dark', '#141416', '#3f3f46'],
                            ['amoled', 'Pure Black', '#000000', '#3f3f46'],
                          ] as const
                        ).map(([val, label, swatchBg, swatchBorder]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setTheme(val)}
                            className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              theme === val ? 'ruan-btn-active' : 'ruan-btn'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-3.5 w-3.5 rounded-sm border shrink-0"
                              style={{ backgroundColor: swatchBg, borderColor: swatchBorder }}
                            />
                            <span className="truncate">{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold ruan-text-muted mb-1.5">
                        Formula Scale
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-md ruan-track p-1">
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
                            className={`rounded py-1 text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                              readerPrefs.mathScale === val
                                ? 'ruan-seg-active'
                                : 'ruan-text-muted hover:opacity-80'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold ruan-text-muted mb-1.5">
                        Text Size
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-md ruan-track p-1">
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
                                ? 'ruan-seg-active'
                                : 'ruan-text-muted hover:opacity-80'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold ruan-text-muted mb-1.5">
                        Column Width
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-md ruan-track p-1">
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
                                ? 'ruan-seg-active'
                                : 'ruan-text-muted hover:opacity-80'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t ruan-border">
                      <button
                        type="button"
                        onClick={handleOpenSettings}
                        className="w-full flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ruan-btn cursor-pointer"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>All Settings</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleOpenSettings}
              aria-label="Open Settings"
              title="Settings (⌘,)"
              className="rounded-md p-1.5 ruan-btn shrink-0 cursor-pointer"
            >
              <Settings className="h-4 w-4" />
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
                    <div className="h-4 w-48 rounded ruan-track animate-pulse" />
                    <div className="h-9 w-3/4 rounded ruan-track animate-pulse" />
                    <div className="h-4 w-full rounded ruan-surface-muted animate-pulse" />
                    <div className="h-4 w-5/6 rounded ruan-surface-muted animate-pulse" />
                    <div className="h-40 w-full rounded ruan-surface-muted animate-pulse" />
                  </div>
                ) : noteError ? (
                  <div className="rounded-lg border ruan-border ruan-surface-muted p-6">
                    <h2 className="text-base font-semibold ruan-text-heading">
                      Unable to load note
                    </h2>
                    <p className="mt-1 text-sm ruan-text-muted">{noteError}</p>
                    <button
                      type="button"
                      onClick={navigateHome}
                      className="mt-4 rounded-md px-3.5 py-2 text-xs font-medium ruan-btn cursor-pointer"
                    >
                      Return to Homepage
                    </button>
                  </div>
                ) : noteDoc ? (
                  <>
                    <div className="mb-6 pb-4 border-b ruan-border flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs ruan-text-muted tabular-nums">
                        <span>{noteDoc.subject || 'Library Root'}</span>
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

                      <div className="ruan-no-print flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleBookmarked()}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            isBookmarked
                              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'ruan-btn'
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
                              : 'ruan-btn'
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
                      onNavigateNote={navigateToNote}
                      onRendered={handleNoteRendered}
                    />

                    {(prevChapter || nextChapter) && (
                      <div className="ruan-no-print mt-12 pt-6 border-t ruan-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        {prevChapter ? (
                          <button
                            type="button"
                            onClick={() => navigateToNote(prevChapter.path)}
                            className="flex items-center gap-2 rounded-lg px-4 py-3 text-left ruan-btn cursor-pointer"
                          >
                            <ChevronLeft className="h-4 w-4 ruan-text-subtle shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[11px] ruan-text-muted">Previous Chapter</div>
                              <div className="text-sm font-medium ruan-text-heading truncate">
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
                            className="flex items-center justify-end gap-2 rounded-lg px-4 py-3 text-right ruan-btn cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] ruan-text-muted">Next Chapter</div>
                              <div className="text-sm font-medium ruan-text-heading truncate">
                                {formatNoteTitle(nextChapter.name)}
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 ruan-text-subtle shrink-0" />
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
                    <div className="text-xs font-semibold ruan-text-heading mb-3">On This Page</div>
                    <ul className="space-y-1.5 border-l ruan-border pl-3 text-xs">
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
                                  ? 'ruan-accent-text font-semibold'
                                  : h.level === 3
                                    ? 'ruan-text-muted hover:opacity-80'
                                    : 'ruan-text hover:opacity-80'
                              }`}
                            >
                              {formatHeadingDisplayText(h.text)}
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
              className="ruan-no-print fixed bottom-5 right-6 z-20 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium shadow-sm ruan-btn cursor-pointer"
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

      {sharedOverlays}
    </div>
  );
}

export default App;
