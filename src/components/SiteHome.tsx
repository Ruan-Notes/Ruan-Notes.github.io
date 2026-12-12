import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  FileText,
  Lock,
  Menu,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type { SubjectEntry, ThemeMode, VaultManifest } from '../types/vault';
import { formatNoteTitle, getAllMarkdownEntries } from '../utils/vaultLinks';

interface SiteHomeProps {
  manifest: VaultManifest | null;
  activePath: string;
  theme: ThemeMode;
  completedPaths: Set<string>;
  bookmarkedPaths: Set<string>;
  onSelectTheme: (theme: ThemeMode) => void;
  onOpenReader: (path?: string) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

const SECURITY_PILLARS = [
  {
    num: '01.',
    title: 'Zero Inline Scripts & Strict Policy',
    body: 'Every page is served under a strict Content Security Policy blocking inline scripts, plugins, and unauthorized third-party requests.',
  },
  {
    num: '02.',
    title: 'Multi-Layer Content Sanitization',
    body: 'Markdown, LaTeX math, SVG figures, and Mermaid diagrams pass through strict tag allowlists, magic-byte verification, and sandboxed isolation.',
  },
  {
    num: '03.',
    title: 'Manifest-Locked Asset Proxy',
    body: 'Only verified files listed in the active repository manifest can be fetched, with redirect blocking, size caps, and rate limiting on every route.',
  },
  {
    num: '04.',
    title: 'Zero Tracking, Browser-Only Preferences',
    body: 'No accounts, analytics scripts, or tracking cookies. Your theme, bookmarks, and reading progress stay strictly in your browser.',
  },
] as const;

const THEME_QUICK_CHOICES: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: 'White' },
  { id: 'sepia', label: 'Warm Read' },
  { id: 'dark', label: 'Charcoal' },
  { id: 'amoled', label: 'Pure Black' },
];

export function SiteHome({
  manifest,
  activePath,
  theme,
  completedPaths,
  bookmarkedPaths,
  onSelectTheme,
  onOpenReader,
  onOpenSearch,
  onOpenSettings,
}: SiteHomeProps) {
  const [subjectQuery, setSubjectQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const subjects = manifest?.subjects ?? [];
  const totalNotes = useMemo(() => (manifest ? getAllMarkdownEntries(manifest).length : 0), [manifest]);
  const totalChapters = manifest?.total_chapters ?? 0;
  const totalAssets = manifest?.total_assets ?? 0;

  const cheatsheetSubjects = useMemo(
    () => subjects.filter((s) => Boolean(s.cheatsheet)),
    [subjects]
  );

  const filteredSubjects = useMemo(() => {
    const q = subjectQuery.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.chapters.some((c) => formatNoteTitle(c.name).toLowerCase().includes(q))
    );
  }, [subjects, subjectQuery]);

  const hasProgress = completedPaths.size > 0 || bookmarkedPaths.size > 0;
  const primaryReadingPath = useMemo(() => {
    if (activePath) return activePath;
    return (
      subjects[0]?.chapters[0]?.path ||
      subjects[0]?.index?.path ||
      manifest?.root_docs[0]?.path ||
      'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md'
    );
  }, [activePath, subjects, manifest]);

  const getSubjectCompletedCount = (subject: SubjectEntry) =>
    subject.chapters.reduce((acc, ch) => acc + (completedPaths.has(ch.path) ? 1 : 0), 0);

  return (
    <div className="min-h-screen flex flex-col ruan-canvas">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 border-b ruan-border ruan-canvas">
        <div className="mx-auto max-w-6xl h-full px-5 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <a
            href="#top"
            className="flex items-center gap-2.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 rounded"
          >
            <BookOpen className="h-4.5 w-4.5 ruan-accent-text shrink-0" />
            <span className="font-display text-base font-bold tracking-tight ruan-text-heading whitespace-nowrap">
              Ruan
            </span>
          </a>

          {/* Zone 2: Clean single-line site navigation */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium ruan-text-muted"
          >
            <a href="#subjects" className="hover:opacity-80 ruan-text whitespace-nowrap transition-opacity">
              Subjects
            </a>
            <a href="#cheatsheets" className="hover:opacity-80 ruan-text whitespace-nowrap transition-opacity">
              Cheat Sheets
            </a>
            <a href="#security" className="hover:opacity-80 ruan-text whitespace-nowrap transition-opacity">
              Security
            </a>
            <a href="#repositories" className="hover:opacity-80 ruan-text whitespace-nowrap transition-opacity">
              Repositories
            </a>
          </nav>

          {/* Zone 3: Compact utility icons + 1 primary CTA */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search library"
              title="Search (⌘K)"
              className="rounded-md p-2 ruan-btn shrink-0 cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings"
              title="Settings & Themes (⌘,)"
              className="rounded-md p-2 ruan-btn shrink-0 cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenReader(primaryReadingPath)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold ruan-primary-btn whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{hasProgress ? 'Continue Reading' : 'Start Reading'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden rounded-md p-2 ruan-btn shrink-0 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile slide-down nav */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b ruan-border ruan-surface px-5 py-4 space-y-3 shadow-lg">
            <nav className="flex flex-col gap-2.5 text-sm font-medium">
              <a
                href="#subjects"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 ruan-text"
              >
                Subjects
              </a>
              <a
                href="#cheatsheets"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 ruan-text"
              >
                Cheat Sheets
              </a>
              <a
                href="#security"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 ruan-text"
              >
                Security
              </a>
              <a
                href="#repositories"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 ruan-text"
              >
                Repositories
              </a>
            </nav>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenReader(primaryReadingPath);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md px-4 py-2.5 text-xs font-semibold ruan-primary-btn cursor-pointer"
            >
              <span>{hasProgress ? 'Continue Reading' : 'Start Reading'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Editorial Hero Section */}
        <section className="border-b ruan-border">
          <div className="mx-auto max-w-6xl px-5 sm:px-8 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-semibold tracking-wider uppercase ruan-accent-text">
                Open Engineering Reference · {manifest?.vault_name || 'Ruan-Annotations'}
              </p>

              <h1 className="font-display font-bold tracking-tight ruan-text-heading leading-[1.08] text-[clamp(2.15rem,4.2vw,3.35rem)]">
                Structured engineering notes, typeset for deep study.
              </h1>

              <p className="text-base sm:text-[17px] leading-relaxed ruan-text-body max-w-xl">
                Read complete electronics, signal processing, electromagnetics, and mathematics
                chapters directly in your browser—with crisp LaTeX equations, interactive Mermaid
                diagrams, exam cheat sheets, and four reading themes.
              </p>

              {/* Primary CTA + Quick Search Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenReader(primaryReadingPath)}
                  className="inline-flex items-center justify-center gap-2 rounded-md px-5 py-3 text-sm font-semibold ruan-primary-btn whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{hasProgress ? 'Resume Last Chapter' : 'Open Study Library'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenSearch}
                  className="flex-1 sm:max-w-xs inline-flex items-center justify-between gap-3 rounded-md px-3.5 py-3 text-xs ruan-btn cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 ruan-text-muted truncate">
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Search chapters, formulas, topics...</span>
                  </span>
                  <kbd className="font-mono text-[10px] ruan-text-subtle shrink-0">⌘K</kbd>
                </button>
              </div>

              {/* Clean unboxed live metrics strip (zero pills, clean mobile 2x2 wrap) */}
              <div className="pt-4 border-t ruan-border grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-5 gap-y-2 text-xs ruan-text-muted tabular-nums">
                <span>
                  <strong className="font-semibold ruan-text-heading">{subjects.length || '—'}</strong>{' '}
                  Subjects
                </span>
                <span aria-hidden="true" className="hidden sm:inline ruan-text-subtle">·</span>
                <span>
                  <strong className="font-semibold ruan-text-heading">{totalChapters || '—'}</strong>{' '}
                  Chapters
                </span>
                <span aria-hidden="true" className="hidden sm:inline ruan-text-subtle">·</span>
                <span>
                  <strong className="font-semibold ruan-text-heading">{totalNotes || '—'}</strong>{' '}
                  Documents
                </span>
                <span aria-hidden="true" className="hidden sm:inline ruan-text-subtle">·</span>
                <span>
                  <strong className="font-semibold ruan-text-heading">{totalAssets}</strong>{' '}
                  Figures
                </span>
              </div>
            </div>

            {/* Right Focal Carrier: Interactive Reading Specimen & Quick Theme Selector */}
            <div className="lg:col-span-5">
              <div className="rounded-xl border ruan-border ruan-surface p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between gap-3 pb-3 border-b ruan-border">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium ruan-text-muted">
                      Active Study Workspace
                    </div>
                    <div className="text-sm font-semibold ruan-text-heading truncate mt-0.5">
                      {formatNoteTitle(primaryReadingPath.split('/').pop() || primaryReadingPath)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenReader(primaryReadingPath)}
                    className="text-xs font-medium ruan-accent-text hover:opacity-80 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open →
                  </button>
                </div>

                {/* Typeset Formula Specimen */}
                <div className="rounded-lg border ruan-border ruan-surface-muted px-4 py-4 space-y-2">
                  <div className="text-[11px] font-medium ruan-text-muted">
                    Shockley Diode &amp; Small-Signal Resistance
                  </div>
                  <div className="font-serif text-lg sm:text-[19px] ruan-text-heading tracking-normal overflow-x-auto leading-snug">
                    <i>I</i>
                    <sub>D</sub> = <i>I</i>
                    <sub>S</sub>
                    <span> (</span>
                    <i>e</i>
                    <sup>
                      <i>V</i>
                      <sub>D</sub> / <i>ηV</i>
                      <sub>T</sub>
                    </sup>
                    <span> − 1)</span>
                  </div>
                  <div className="font-serif text-xs sm:text-[13px] ruan-text-muted">
                    <i>r</i>
                    <sub>d</sub> = <i>ηV</i>
                    <sub>T</sub> / <i>I</i>
                    <sub>D</sub>
                    <span className="mx-2 font-sans ruan-text-subtle">·</span>
                    <i>V</i>
                    <sub>T</sub> ≈ 25.85 mV at 300 K
                  </div>
                </div>

                {/* Direct 4-Theme Surface Switcher */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium ruan-text-muted">Reading Surface</span>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="text-[11px] ruan-accent-text hover:opacity-80 cursor-pointer"
                    >
                      All display settings
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
                    {THEME_QUICK_CHOICES.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onSelectTheme(opt.id)}
                        aria-pressed={theme === opt.id}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          theme === opt.id ? 'ruan-btn-active' : 'ruan-btn'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Progress summary */}
                <div className="pt-3 border-t ruan-border flex items-center justify-between text-xs ruan-text-muted tabular-nums">
                  <span>
                    Studied:{' '}
                    <strong className="font-medium ruan-text-heading">
                      {completedPaths.size}
                    </strong>{' '}
                    · Bookmarked:{' '}
                    <strong className="font-medium ruan-text-heading">
                      {bookmarkedPaths.size}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1 ruan-text-muted">
                    <Lock className="h-3 w-3 ruan-accent-text" />
                    <span>Local-only</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Subject Library Catalog */}
        <section id="subjects" className="scroll-mt-20 py-14 sm:py-16 border-b ruan-border">
          <div className="mx-auto max-w-6xl px-5 sm:px-8 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight ruan-text-heading">
                  Subject Library
                </h2>
                <p className="text-sm ruan-text-muted mt-1">
                  Browse every engineering discipline directly from the synchronized vault.
                </p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ruan-text-subtle" />
                <input
                  type="search"
                  value={subjectQuery}
                  onChange={(e) => setSubjectQuery(e.target.value)}
                  placeholder="Filter subjects or chapters..."
                  aria-label="Filter subjects or chapters"
                  className="w-full rounded-md border ruan-border ruan-surface pl-9 pr-3 py-2 text-xs ruan-text-heading placeholder:opacity-60 focus:outline-none focus:border-neutral-500"
                />
              </div>
            </div>

            {!manifest ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-48 rounded-xl border ruan-border ruan-surface-muted animate-pulse"
                  />
                ))}
              </div>
            ) : filteredSubjects.length === 0 ? (
              <div className="rounded-xl border ruan-border ruan-surface-muted p-10 text-center text-sm ruan-text-muted">
                No subjects matched &ldquo;{subjectQuery}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredSubjects.map((subject) => {
                  const doneCount = getSubjectCompletedCount(subject);
                  const totalSubChapters = subject.chapters.length;
                  const entryPath =
                    subject.chapters[0]?.path ||
                    subject.index?.path ||
                    subject.cheatsheet?.path ||
                    subject.other_notes[0]?.path;

                  return (
                    <div
                      key={subject.name}
                      className="rounded-xl border ruan-border ruan-surface p-5 flex flex-col justify-between gap-4 transition-colors hover:border-neutral-500/50"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => entryPath && onOpenReader(entryPath)}
                            className="text-left font-display text-base font-bold ruan-text-heading hover:opacity-80 transition-opacity cursor-pointer"
                          >
                            {subject.name}
                          </button>
                          <span className="text-xs font-mono tabular-nums ruan-text-muted whitespace-nowrap shrink-0">
                            {totalSubChapters} ch
                          </span>
                        </div>

                        {totalSubChapters > 0 && doneCount > 0 && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] ruan-text-muted tabular-nums">
                              <span>Studied</span>
                              <span>
                                {doneCount}/{totalSubChapters}
                              </span>
                            </div>
                            <div className="h-1 w-full rounded-full ruan-track overflow-hidden">
                              <div
                                className="h-full w-full origin-left ruan-accent-bg"
                                style={{
                                  transform: `scaleX(${doneCount / totalSubChapters})`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Preview first 3 chapters */}
                        <ul className="space-y-1.5 pt-1">
                          {subject.chapters.slice(0, 3).map((ch) => (
                            <li key={ch.path}>
                              <button
                                type="button"
                                onClick={() => onOpenReader(ch.path)}
                                className="w-full text-left text-xs ruan-text-body hover:opacity-80 truncate flex items-center gap-1.5 cursor-pointer"
                              >
                                <FileText className="h-3 w-3 shrink-0 ruan-text-subtle" />
                                <span className="truncate">{formatNoteTitle(ch.name)}</span>
                              </button>
                            </li>
                          ))}
                          {subject.chapters.length > 3 && (
                            <li className="text-[11px] ruan-text-subtle pl-4.5 tabular-nums">
                              + {subject.chapters.length - 3} more chapters
                            </li>
                          )}
                        </ul>
                      </div>

                      <div className="pt-3 border-t ruan-border flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          {subject.index && (
                            <button
                              type="button"
                              onClick={() => onOpenReader(subject.index!.path)}
                              className="ruan-text-muted hover:opacity-80 whitespace-nowrap cursor-pointer"
                            >
                              Syllabus
                            </button>
                          )}
                          {subject.cheatsheet && (
                            <button
                              type="button"
                              onClick={() => onOpenReader(subject.cheatsheet!.path)}
                              className="inline-flex items-center gap-1 ruan-accent-text hover:opacity-80 whitespace-nowrap cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>Cheat Sheet</span>
                            </button>
                          )}
                        </div>
                        {entryPath && (
                          <button
                            type="button"
                            onClick={() => onOpenReader(entryPath)}
                            className="font-medium ruan-text-heading hover:opacity-75 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Read →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Quick Reference Cheat Sheets */}
        {cheatsheetSubjects.length > 0 && (
          <section id="cheatsheets" className="scroll-mt-20 py-14 sm:py-16 border-b ruan-border ruan-surface-muted">
            <div className="mx-auto max-w-6xl px-5 sm:px-8 space-y-6">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight ruan-text-heading">
                  Formula Cheat Sheets
                </h2>
                <p className="text-sm ruan-text-muted mt-1">
                  Condensed equations, identities, and circuit tables ready for rapid revision.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {cheatsheetSubjects.map((subject) => (
                  <button
                    key={subject.name}
                    type="button"
                    onClick={() => onOpenReader(subject.cheatsheet!.path)}
                    className="flex items-center justify-between gap-3 rounded-lg border ruan-border ruan-surface px-4 py-3.5 text-left ruan-hover transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold ruan-text-heading truncate">
                        {subject.name}
                      </div>
                      <div className="text-xs ruan-text-muted mt-0.5 tabular-nums">
                        Cheat Sheet · {subject.chapters.length} chapters
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 ruan-accent-text shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Security & Architecture Section */}
        <section id="security" className="scroll-mt-20 py-14 sm:py-16 border-b ruan-border">
          <div className="mx-auto max-w-6xl px-5 sm:px-8 space-y-8">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight ruan-text-heading">
                Built with defense-in-depth web security
              </h2>
              <p className="text-sm ruan-text-muted mt-1.5 leading-relaxed">
                Every request, document render, diagram, and image asset is validated and isolated
                before reaching your screen.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {SECURITY_PILLARS.map((item) => (
                <div
                  key={item.num}
                  className="rounded-xl border ruan-border ruan-surface p-5 space-y-2"
                >
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-semibold ruan-accent-text">
                      {item.num}
                    </span>
                    <h3 className="font-display text-base font-semibold ruan-text-heading">
                      {item.title}
                    </h3>
                  </div>
                  <p className="text-sm leading-relaxed ruan-text-body">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer with GitHub Repositories */}
      <footer id="repositories" className="py-10 ruan-sidebar border-t ruan-border">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 ruan-accent-text" />
              <span className="font-display text-sm font-bold ruan-text-heading">
                Ruan Annotations
              </span>
            </div>
            <p className="text-xs ruan-text-muted">
              Open engineering notes reader · MIT Licensed · Zero tracking
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <a
              href="https://github.com/Ruan-Notes/Ruan-Notes.github.io"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium ruan-text hover:opacity-80"
            >
              <span>Ruan-Notes/Ruan-Notes.github.io</span>
              <ExternalLink className="h-3 w-3 ruan-text-subtle" />
            </a>
            <a
              href="https://github.com/priyankparan/Ruan-Annotations"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium ruan-text hover:opacity-80"
            >
              <span>priyankparan/Ruan-Annotations</span>
              <ExternalLink className="h-3 w-3 ruan-text-subtle" />
            </a>
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-medium ruan-text-muted hover:opacity-80 cursor-pointer"
            >
              Settings & Sync
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default SiteHome;
