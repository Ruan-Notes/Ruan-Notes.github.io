import { memo, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  ListChecks,
  Settings,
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
  onCloseMobile: () => void;
  onSelectNote: (path: string) => void;
  onOpenSettings: () => void;
  onGoHome?: () => void;
}

export const VaultSidebar = memo(function VaultSidebar({
  manifest,
  activePath,
  completedPaths,
  bookmarkedPaths,
  openOnMobile,
  onCloseMobile,
  onSelectNote,
  onOpenSettings,
  onGoHome,
}: VaultSidebarProps) {
  const [filter, setFilter] = useState<SidebarFilter>('all');
  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    const activeSub = activePath.includes('/') ? activePath.split('/')[0] : 'Analog Electronics';
    initial.add(activeSub);
    return initial;
  });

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
      <span className="text-[11px] font-mono tabular-nums ruan-text-subtle shrink-0">
        {done}/{total}
      </span>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col ruan-sidebar border-r ruan-border">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 h-14 border-b ruan-border shrink-0">
        <button
          type="button"
          onClick={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              const homePath =
                manifest?.root_docs.find((d) => d.name === 'README.md')?.path ||
                manifest?.root_docs[0]?.path ||
                manifest?.subjects[0]?.index?.path ||
                manifest?.subjects[0]?.chapters[0]?.path ||
                'README.md';
              onSelectNote(homePath);
            }
            onCloseMobile();
          }}
          title="Back to Ruan homepage"
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 rounded cursor-pointer"
        >
          <BookOpen className="h-4 w-4 ruan-accent-text shrink-0" />
          <span className="font-display text-base font-bold tracking-tight ruan-text-heading whitespace-nowrap">
            Ruan
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-md ruan-text-muted ruan-hover cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Segmented Control */}
      <div className="px-3 pt-3 pb-2 border-b ruan-border">
        <div className="grid grid-cols-3 gap-1 rounded-lg ruan-track p-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              filter === 'all' ? 'ruan-seg-active' : 'ruan-text-muted hover:opacity-80'
            }`}
          >
            Vault
          </button>
          <button
            type="button"
            onClick={() => setFilter('bookmarks')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              filter === 'bookmarks' ? 'ruan-seg-active' : 'ruan-text-muted hover:opacity-80'
            }`}
          >
            Saved ({bookmarkedPaths.size})
          </button>
          <button
            type="button"
            onClick={() => setFilter('completed')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              filter === 'completed' ? 'ruan-seg-active' : 'ruan-text-muted hover:opacity-80'
            }`}
          >
            Done ({completedPaths.size})
          </button>
        </div>

        {/* Overall study progress bar */}
        <div className="mt-2.5 px-1">
          <div className="flex items-center justify-between text-[11px] ruan-text-muted mb-1">
            <span>Chapter Progress</span>
            <span className="font-mono tabular-nums">
              {completedChaptersCount}/{totalChapters}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full ruan-track overflow-hidden">
            <div
              className="h-full w-full origin-left ruan-accent-bg transition-transform duration-200"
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
              <div key={i} className="h-7 rounded ruan-track animate-pulse" />
            ))}
          </div>
        ) : filter !== 'all' ? (
          filteredFlatNotes.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs ruan-text-muted">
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
                    className={`w-full flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      isActive ? 'ruan-nav-active' : 'ruan-text ruan-hover'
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
                      <div className="text-[11px] ruan-text-muted truncate">{subjectLabel}</div>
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
              <div className="pb-2 mb-2 border-b ruan-border space-y-0.5">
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
                      className={`w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        isActive ? 'ruan-nav-active' : 'ruan-text ruan-hover'
                      }`}
                    >
                      {doc.name === 'TRACKER.md' ? (
                        <ListChecks className="h-3.5 w-3.5 shrink-0 ruan-text-muted" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 ruan-text-muted" />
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
                      className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        isSubjectActive ? 'ruan-text-heading' : 'ruan-text ruan-hover'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 ruan-text-subtle" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 ruan-text-subtle" />
                        )}
                        <span className="truncate">{subject.name}</span>
                      </span>
                      {renderSubjectProgress(subject)}
                    </button>

                    {isOpen && (
                      <div className="mt-0.5 ml-3 pl-2.5 border-l ruan-border space-y-0.5">
                        {subject.index && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectNote(subject.index!.path);
                              onCloseMobile();
                            }}
                            className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer ${
                              activePath === subject.index.path
                                ? 'ruan-nav-active font-medium'
                                : 'ruan-text-muted ruan-hover'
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
                            className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer ${
                              activePath === subject.cheatsheet.path
                                ? 'ruan-nav-active font-medium'
                                : 'ruan-text-muted ruan-hover'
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
                              className={`w-full flex items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                                isActive ? 'ruan-nav-active font-medium' : 'ruan-text ruan-hover'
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
                              className={`w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                                isActive
                                  ? 'ruan-nav-active font-medium'
                                  : 'ruan-text-muted ruan-hover'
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

      {/* Settings Footer */}
      <div className="p-3 border-t ruan-border shrink-0">
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenSettings();
          }}
          className="w-full flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ruan-btn whitespace-nowrap cursor-pointer"
        >
          <Settings className="h-3.5 w-3.5 shrink-0" />
          <span>Settings &amp; Themes</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[276px] shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile slide-over drawer */}
      {openOnMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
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

