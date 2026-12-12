import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  FolderOpen,
  ListChecks,
  Sparkles,
  X,
} from 'lucide-react';
import type { SubjectEntry, VaultManifest } from '../types/vault';
import { formatNoteTitle, getAllMarkdownEntries } from '../utils/vaultLinks';

type SidebarFilter = 'all' | 'bookmarks' | 'completed';

interface VaultSidebarProps {
  manifest: VaultManifest | null;
  activePath: string;
  completedPaths: Set<string>;
  bookmarkedPaths: Set<string>;
  openOnMobile: boolean;
  offlineCachingProgress: { done: number; total: number } | null;
  isLocalVault: boolean;
  onCloseMobile: () => void;
  onSelectNote: (path: string) => void;
  onImportLocalFolder: (files: FileList) => void;
  onCacheAllOffline: () => void;
}

export const VaultSidebar = memo(function VaultSidebar({
  manifest,
  activePath,
  completedPaths,
  bookmarkedPaths,
  openOnMobile,
  offlineCachingProgress,
  isLocalVault,
  onCloseMobile,
  onSelectNote,
  onImportLocalFolder,
  onCacheAllOffline,
}: VaultSidebarProps) {
  const [filter, setFilter] = useState<SidebarFilter>('all');
  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    const activeSub = activePath.includes('/') ? activePath.split('/')[0] : 'Analog Electronics';
    initial.add(activeSub);
    return initial;
  });
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!activePath.includes('/')) return;
    const activeSub = activePath.split('/')[0];
    setExpandedSubjects((prev) => {
      if (prev.has(activeSub)) return prev;
      const next = new Set(prev);
      next.add(activeSub);
      return next;
    });
  }, [activePath]);

  const toggleSubject = (name: string) => {
    setExpandedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const filteredFlatNotes = useMemo(() => {
    if (!manifest || filter === 'all') return [];
    const entries = getAllMarkdownEntries(manifest);
    return entries.filter((entry) =>
      filter === 'bookmarks' ? bookmarkedPaths.has(entry.path) : completedPaths.has(entry.path)
    );
  }, [manifest, filter, bookmarkedPaths, completedPaths]);

  const totalChapters = manifest?.total_chapters ?? 0;
  const completedChaptersCount = useMemo(() => {
    if (!manifest) return 0;
    let count = 0;
    for (const subject of manifest.subjects) {
      for (const ch of subject.chapters) {
        if (completedPaths.has(ch.path)) count++;
      }
    }
    return count;
  }, [manifest, completedPaths]);

  const renderSubjectProgress = (subject: SubjectEntry) => {
    const total = subject.chapters.length;
    if (total === 0) return null;
    const done = subject.chapters.filter((ch) => completedPaths.has(ch.path)).length;
    return (
      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
        {done}/{total}
      </span>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-50/70 dark:bg-slate-900/70 border-r border-slate-200 dark:border-slate-800">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => onSelectNote('README.md')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
        >
          <BookOpen className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Ruan
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Segmented Control */}
      <div className="px-3 pt-3 pb-2 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              filter === 'all'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Vault
          </button>
          <button
            type="button"
            onClick={() => setFilter('bookmarks')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
              filter === 'bookmarks'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Saved ({bookmarkedPaths.size})
          </button>
          <button
            type="button"
            onClick={() => setFilter('completed')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
              filter === 'completed'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Done ({completedPaths.size})
          </button>
        </div>

        {/* Overall study progress bar */}
        <div className="mt-2.5 px-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            <span>Chapter Progress</span>
            <span className="font-mono tabular-nums">
              {completedChaptersCount}/{totalChapters}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full w-full origin-left bg-sky-600 dark:bg-sky-500 transition-transform duration-200"
              style={{
                transform: `scaleX(${totalChapters > 0 ? completedChaptersCount / totalChapters : 0})`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Scrollable tree */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1" aria-label="Vault navigation">
        {!manifest ? (
          <div className="space-y-2 px-2 py-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="h-7 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : filter !== 'all' ? (
          filteredFlatNotes.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {filter === 'bookmarks'
                ? 'No saved notes yet. Bookmark any note from the reader toolbar.'
                : 'No completed chapters yet. Mark a chapter as studied while reading.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredFlatNotes.map((entry) => {
                const isActive = activePath === entry.path;
                const subjectLabel = entry.path.includes('/') ? entry.path.split('/')[0] : 'Vault';
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => {
                      onSelectNote(entry.path);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-sky-50 text-sky-900 dark:bg-sky-950/60 dark:text-sky-100'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {filter === 'bookmarks' ? (
                      <Bookmark className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">
                        {formatNoteTitle(entry.name)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {subjectLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <>
            {/* Root documents */}
            {manifest.root_docs.length > 0 && (
              <div className="pb-2 mb-2 border-b border-slate-200/80 dark:border-slate-800/80 space-y-0.5">
                {manifest.root_docs.map((doc) => {
                  const isActive = activePath === doc.path;
                  return (
                    <button
                      key={doc.path}
                      type="button"
                      onClick={() => {
                        onSelectNote(doc.path);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {doc.name === 'TRACKER.md' ? (
                        <ListChecks className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                      )}
                      <span className="truncate">{formatNoteTitle(doc.name)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Subjects Accordion */}
            <div className="space-y-1">
              {manifest.subjects.map((subject) => {
                const isOpen = expandedSubjects.has(subject.name);
                const isSubjectActive = activePath.startsWith(`${subject.name}/`);

                return (
                  <div key={subject.name}>
                    <button
                      type="button"
                      onClick={() => toggleSubject(subject.name)}
                      className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold transition-colors ${
                        isSubjectActive
                          ? 'text-slate-950 dark:text-white'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate">{subject.name}</span>
                      </span>
                      {renderSubjectProgress(subject)}
                    </button>

                    {isOpen && (
                      <div className="mt-0.5 ml-3 pl-2.5 border-l border-slate-200 dark:border-slate-800 space-y-0.5">
                        {subject.index && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectNote(subject.index!.path);
                              onCloseMobile();
                            }}
                            className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                              activePath === subject.index.path
                                ? 'bg-sky-50 font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="truncate">Syllabus Index</span>
                          </button>
                        )}

                        {subject.cheatsheet && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectNote(subject.cheatsheet!.path);
                              onCloseMobile();
                            }}
                            className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                              activePath === subject.cheatsheet.path
                                ? 'bg-sky-50 font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <Sparkles className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span className="truncate">Cheat Sheet</span>
                          </button>
                        )}

                        {subject.chapters.map((chapter) => {
                          const isActive = activePath === chapter.path;
                          const isDone = completedPaths.has(chapter.path);
                          const isBookmarked = bookmarkedPaths.has(chapter.path);

                          return (
                            <button
                              key={chapter.path}
                              type="button"
                              onClick={() => {
                                onSelectNote(chapter.path);
                                onCloseMobile();
                              }}
                              className={`w-full flex items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                isActive
                                  ? 'bg-sky-50 font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="truncate">{formatNoteTitle(chapter.name)}</span>
                              <span className="flex items-center gap-1 shrink-0">
                                {isBookmarked && (
                                  <Bookmark className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                                )}
                                {isDone && (
                                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                )}
                              </span>
                            </button>
                          );
                        })}

                        {subject.other_notes.map((other) => {
                          const isActive = activePath === other.path;
                          return (
                            <button
                              key={other.path}
                              type="button"
                              onClick={() => {
                                onSelectNote(other.path);
                                onCloseMobile();
                              }}
                              className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                isActive
                                  ? 'bg-sky-50 font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                                  : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="truncate">{formatNoteTitle(other.name)}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </nav>

      {/* Local & Offline Vault Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
        {!isLocalVault && manifest && (
          <button
            type="button"
            disabled={offlineCachingProgress !== null}
            onClick={onCacheAllOffline}
            className="w-full flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap tabular-nums"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>
              {offlineCachingProgress
                ? `Caching Offline (${offlineCachingProgress.done}/${offlineCachingProgress.total})`
                : 'Save Vault Offline'}
            </span>
          </button>
        )}
        <input
          ref={folderInputRef}
          type="file"
          className="hidden"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportLocalFolder(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span>Open Local Vault Folder</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {openOnMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-[290px] max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
});
