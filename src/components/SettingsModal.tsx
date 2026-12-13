import { useEffect, useState } from 'react';
import {
  Check,
  Database,
  ExternalLink,
  Info,
  Palette,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ReaderPrefs, ThemeMode, VaultManifest } from '../types/vault';
import { indexAllVaultNotes } from '../utils/vaultClient';
import { getAllMarkdownEntries } from '../utils/vaultLinks';

type SettingsTab = 'appearance' | 'sync' | 'about';

interface SettingsModalProps {
  open: boolean;
  theme: ThemeMode;
  readerPrefs: ReaderPrefs;
  manifest: VaultManifest | null;
  syncing: boolean;
  syncMessage: string | null;
  bookmarksCount: number;
  completedCount: number;
  onClose: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  onUpdateReaderPrefs: (prefs: ReaderPrefs) => void;
  onResetReaderPrefs: () => void;
  onSyncVault: () => Promise<void>;
  onResetProgress: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemeMode;
  label: string;
  description: string;
  preview: {
    canvas: string;
    sidebar: string;
    border: string;
    heading: string;
    line: string;
    accent: string;
    mathBg: string;
  };
}> = [
  {
    id: 'light',
    label: 'White',
    description: 'Crisp pure white canvas with ink black controls',
    preview: {
      canvas: '#ffffff',
      sidebar: '#f5f5f5',
      border: '#d4d4d8',
      heading: '#09090b',
      line: '#a1a1aa',
      accent: '#111111',
      mathBg: '#f5f5f5',
    },
  },
  {
    id: 'sepia',
    label: 'Warm Read',
    description: 'Gentle yellowish paper tone for long study',
    preview: {
      canvas: '#fbf5e6',
      sidebar: '#f0e5c9',
      border: '#d6c59e',
      heading: '#2a2015',
      line: '#9b876c',
      accent: '#7c3b0a',
      mathBg: '#f3e8ce',
    },
  },
  {
    id: 'dark',
    label: 'Charcoal Dark',
    description: 'Matte neutral dark surface without blue glare',
    preview: {
      canvas: '#0b0b0c',
      sidebar: '#141416',
      border: '#2e2e32',
      heading: '#ffffff',
      line: '#71717a',
      accent: '#ffffff',
      mathBg: '#18181b',
    },
  },
  {
    id: 'amoled',
    label: 'Pure Black (AMOLED)',
    description: 'True #000 pitch black for OLED displays',
    preview: {
      canvas: '#000000',
      sidebar: '#000000',
      border: '#202024',
      heading: '#ffffff',
      line: '#71717a',
      accent: '#ffffff',
      mathBg: '#060607',
    },
  },
];

const REPOSITORIES = [
  {
    name: 'Ruan-Notes/Ruan-Notes.github.io',
    role: 'Website Source',
    description: 'Source code, security architecture, and web platform releases.',
    url: 'https://github.com/Ruan-Notes/Ruan-Notes.github.io',
  },
  {
    name: 'priyankparan/Ruan-Annotations',
    role: 'Notes Library',
    description: 'Engineering study notes, chapters, cheat sheets, and SVG figures.',
    url: 'https://github.com/priyankparan/Ruan-Annotations',
  },
] as const;

const SHORTCUTS = [
  { keys: '⌘K / Ctrl+K', action: 'Search chapters, headings, and formulas' },
  { keys: '⌘, / Ctrl+,', action: 'Open or close Settings' },
  { keys: 'Alt + ← / →', action: 'Navigate to previous or next chapter' },
  { keys: 'Esc', action: 'Close active overlay or modal' },
] as const;

function formatSyncTimestamp(iso?: string): string {
  if (!iso) return 'Not refreshed yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function SettingsModal({
  open,
  theme,
  readerPrefs,
  manifest,
  syncing,
  syncMessage,
  bookmarksCount,
  completedCount,
  onClose,
  onSelectTheme,
  onUpdateReaderPrefs,
  onResetReaderPrefs,
  onSyncVault,
  onResetProgress,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [indexingSearch, setIndexingSearch] = useState(false);
  const [indexStatus, setIndexStatus] = useState<string | null>(null);
  const [confirmResetProgress, setConfirmResetProgress] = useState(false);
  const [progressNotice, setProgressNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmResetProgress(false);
      setProgressNotice(null);
    }
  }, [open]);

  if (!open) return null;

  const totalMarkdownFiles = manifest ? getAllMarkdownEntries(manifest).length : 0;

  const handleRebuildSearchIndex = async () => {
    if (indexingSearch) return;
    setIndexingSearch(true);
    setIndexStatus(null);
    try {
      const data = await indexAllVaultNotes(manifest);
      setIndexStatus(`Indexed ${data.indexed}/${data.total} notes for instant full-text search.`);
    } catch {
      setIndexStatus('Unable to build search index right now.');
    } finally {
      setIndexingSearch(false);
    }
  };

  const tabs: ReadonlyArray<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'sync', label: 'Library & Sync', icon: RefreshCw },
    { id: 'about', label: 'Repositories', icon: Info },
  ];

  const sourceLabel =
    manifest?.source === 'github'
      ? 'GitHub'
      : manifest?.source === 'bundled'
        ? 'Snapshot'
        : 'Loading';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl border ruan-border ruan-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b ruan-border shrink-0">
          <div>
            <h2
              id="settings-modal-title"
              className="font-display text-base font-bold ruan-text-heading tracking-tight"
            >
              Settings
            </h2>
            <p className="text-xs ruan-text-muted">
              Themes, reading typography, GitHub sync, and source repositories
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-md p-1.5 ruan-text-muted ruan-hover transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Side Navigation (Desktop) / Top Tabs (Mobile) */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex sm:flex-col gap-1 p-2.5 sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r ruan-border ruan-sidebar overflow-x-auto"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected ? 'ruan-nav-active' : 'ruan-text-muted ruan-hover'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Tab Content */}
          <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-6">
            {activeTab === 'appearance' && (
              <>
                <section>
                  <div className="mb-3">
                    <h3 className="text-sm font-semibold ruan-text-heading">
                      Background &amp; Theme
                    </h3>
                    <p className="text-xs ruan-text-muted mt-0.5">
                      Choose a color background tailored to your lighting and display panel.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {THEME_OPTIONS.map((opt) => {
                      const active = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onSelectTheme(opt.id)}
                          aria-pressed={active}
                          className={`group rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                            active ? 'ruan-btn-active' : 'ruan-border ruan-surface ruan-hover'
                          }`}
                        >
                          {/* Miniature live palette preview */}
                          <div
                            className="h-16 w-full rounded-md border overflow-hidden flex mb-2.5"
                            style={{
                              backgroundColor: opt.preview.canvas,
                              borderColor: opt.preview.border,
                            }}
                          >
                            <div
                              className="w-1/4 h-full border-r p-1.5 flex flex-col gap-1"
                              style={{
                                backgroundColor: opt.preview.sidebar,
                                borderColor: opt.preview.border,
                              }}
                            >
                              <div
                                className="h-1.5 w-4/5 rounded-xs"
                                style={{ backgroundColor: opt.preview.accent }}
                              />
                              <div
                                className="h-1 w-full rounded-xs opacity-50"
                                style={{ backgroundColor: opt.preview.line }}
                              />
                              <div
                                className="h-1 w-3/4 rounded-xs opacity-40"
                                style={{ backgroundColor: opt.preview.line }}
                              />
                            </div>
                            <div className="flex-1 p-2 flex flex-col justify-between">
                              <div className="space-y-1">
                                <div
                                  className="h-1.5 w-2/5 rounded-xs"
                                  style={{ backgroundColor: opt.preview.heading }}
                                />
                                <div
                                  className="h-1 w-4/5 rounded-xs opacity-65"
                                  style={{ backgroundColor: opt.preview.line }}
                                />
                              </div>
                              <div
                                className="h-5 rounded-xs border px-1.5 flex items-center justify-center"
                                style={{
                                  backgroundColor: opt.preview.mathBg,
                                  borderColor: opt.preview.border,
                                }}
                              >
                                <div
                                  className="h-1 w-1/2 rounded-xs"
                                  style={{ backgroundColor: opt.preview.accent }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold ruan-text-heading">
                              {opt.label}
                            </span>
                            {active && (
                              <Check className="h-3.5 w-3.5 ruan-accent-text shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] ruan-text-muted mt-0.5 leading-snug">
                            {opt.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="pt-4 border-t ruan-border space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold ruan-text-heading">
                        Reading &amp; Formula Typography
                      </h3>
                      <p className="text-xs ruan-text-muted mt-0.5">
                        Tune text size, LaTeX equation scale, line rhythm, and measure.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onResetReaderPrefs}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ruan-btn whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="text-xs font-medium ruan-text-muted mb-1.5">
                        Formula Scale
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-md p-1 ruan-track">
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
                            onClick={() =>
                              onUpdateReaderPrefs({ ...readerPrefs, mathScale: val })
                            }
                            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums ${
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
                      <div className="text-xs font-medium ruan-text-muted mb-1.5">Text Size</div>
                      <div className="grid grid-cols-3 gap-1 rounded-md p-1 ruan-track">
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
                            onClick={() =>
                              onUpdateReaderPrefs({ ...readerPrefs, fontSize: val })
                            }
                            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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
                      <div className="text-xs font-medium ruan-text-muted mb-1.5">
                        Line Spacing
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-md p-1 ruan-track">
                        {(
                          [
                            ['normal', 'Standard'],
                            ['relaxed', 'Relaxed'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onUpdateReaderPrefs({ ...readerPrefs, lineHeight: val })
                            }
                            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              readerPrefs.lineHeight === val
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
                      <div className="text-xs font-medium ruan-text-muted mb-1.5">
                        Column Width
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-md p-1 ruan-track">
                        {(
                          [
                            ['focused', 'Focused (76ch)'],
                            ['wide', 'Wide (96ch)'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => onUpdateReaderPrefs({ ...readerPrefs, width: val })}
                            className={`rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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
                  </div>

                  {/* Live Typography Preview */}
                  <div className="rounded-lg border ruan-border ruan-canvas p-4">
                    <div className="text-[11px] font-medium ruan-text-muted mb-1.5">
                      Live Reading Preview
                    </div>
                    <p
                      className="ruan-text-body"
                      style={{
                        fontSize: readerPrefs.fontSize,
                        lineHeight: readerPrefs.lineHeight === 'relaxed' ? 1.94 : 1.76,
                      }}
                    >
                      In forward bias, diode current rises exponentially with junction voltage{' '}
                      <span
                        className="font-serif ruan-text-heading"
                        style={{
                          fontSize: `calc(1em * ${readerPrefs.mathScale})`,
                        }}
                      >
                        <i>I</i>
                        <sub>D</sub> = <i>I</i>
                        <sub>S</sub>(<i>e</i>
                        <sup>
                          <i>V</i>
                          <sub>D</sub>/<i>ηV</i>
                          <sub>T</sub>
                        </sup>{' '}
                        − 1)
                      </span>
                      , yielding a small-signal dynamic resistance of{' '}
                      <span
                        className="font-serif ruan-text-heading"
                        style={{
                          fontSize: `calc(1em * ${readerPrefs.mathScale})`,
                        }}
                      >
                        <i>r</i>
                        <sub>d</sub> = <i>ηV</i>
                        <sub>T</sub> / <i>I</i>
                        <sub>D</sub>
                      </span>
                      .
                    </p>
                  </div>
                </section>
              </>
            )}

            {activeTab === 'sync' && (
              <>
                <section>
                  <div className="mb-3">
                    <h3 className="text-sm font-semibold ruan-text-heading">Library Status</h3>
                    <p className="text-xs ruan-text-muted mt-0.5">
                      Notes are served directly from the public GitHub repository with SHA change
                      detection.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-lg border ruan-border ruan-surface-muted p-3">
                      <div className="text-[11px] ruan-text-muted">Source</div>
                      <div className="mt-1 text-sm font-semibold ruan-text-heading truncate">
                        {sourceLabel}
                      </div>
                    </div>
                    <div className="rounded-lg border ruan-border ruan-surface-muted p-3">
                      <div className="text-[11px] ruan-text-muted">Subjects</div>
                      <div className="mt-1 text-sm font-semibold ruan-text-heading tabular-nums">
                        {manifest?.subject_count ?? 0}
                      </div>
                    </div>
                    <div className="rounded-lg border ruan-border ruan-surface-muted p-3">
                      <div className="text-[11px] ruan-text-muted">Chapters</div>
                      <div className="mt-1 text-sm font-semibold ruan-text-heading tabular-nums">
                        {manifest?.total_chapters ?? 0}
                      </div>
                    </div>
                    <div className="rounded-lg border ruan-border ruan-surface-muted p-3">
                      <div className="text-[11px] ruan-text-muted">Figures</div>
                      <div className="mt-1 text-sm font-semibold ruan-text-heading tabular-nums">
                        {manifest?.total_assets ?? 0}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ruan-text-muted px-1">
                    <span>
                      Last refreshed:{' '}
                      <strong className="font-medium ruan-text">
                        {formatSyncTimestamp(manifest?.last_synced_at)}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      Progress: {completedCount} studied · {bookmarksCount} saved
                    </span>
                  </div>
                </section>

                <section className="pt-4 border-t ruan-border space-y-3">
                  <h3 className="text-sm font-semibold ruan-text-heading">Library Actions</h3>

                  {/* Sync with GitHub */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border ruan-border ruan-surface-muted p-3.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold ruan-text-heading">
                        Sync Library with GitHub
                      </div>
                      <p className="text-xs ruan-text-muted mt-0.5">
                        Checks GitHub SHA hashes and refreshes any updated or newly added chapters.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void onSyncVault()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ruan-btn disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
                    </button>
                  </div>

                  {/* Rebuild Full-Text Search Index */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border ruan-border ruan-surface-muted p-3.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold ruan-text-heading">
                        Full-Text Search Index
                      </div>
                      <p className="text-xs ruan-text-muted mt-0.5">
                        Pre-indexes all {totalMarkdownFiles} documents on the server so formula and
                        body search matches unread chapters too.
                      </p>
                      {indexStatus && (
                        <p className="text-xs ruan-accent-text mt-1">{indexStatus}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={indexingSearch}
                      onClick={() => void handleRebuildSearchIndex()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ruan-btn disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Database className="h-3.5 w-3.5" />
                      <span>{indexingSearch ? 'Indexing...' : 'Index All Notes'}</span>
                    </button>
                  </div>

                  {/* Reset Study Progress */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border ruan-border ruan-surface-muted p-3.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold ruan-text-heading">
                        Reset Bookmarks &amp; Studied Progress
                      </div>
                      <p className="text-xs ruan-text-muted mt-0.5">
                        Clears saved bookmarks and chapter completion marks stored in this browser.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {confirmResetProgress ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmResetProgress(false)}
                            className="rounded-md px-3 py-2 text-xs font-medium ruan-btn whitespace-nowrap cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onResetProgress();
                              setConfirmResetProgress(false);
                              setProgressNotice('Bookmarks and studied progress have been reset.');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-600 bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap cursor-pointer"
                          >
                            <span>Confirm Reset</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={bookmarksCount === 0 && completedCount === 0}
                          onClick={() => setConfirmResetProgress(true)}
                          className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ruan-btn disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reset Progress</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(syncMessage || progressNotice) && (
                    <div className="rounded-md border ruan-border ruan-surface px-3 py-2 text-xs ruan-text">
                      {progressNotice || syncMessage}
                    </div>
                  )}
                </section>
              </>
            )}

            {activeTab === 'about' && (
              <>
                <section>
                  <div className="mb-3">
                    <h3 className="text-sm font-semibold ruan-text-heading">
                      GitHub Repositories
                    </h3>
                    <p className="text-xs ruan-text-muted mt-0.5">
                      Browse the website source code or contribute directly to the study notes
                      library.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {REPOSITORIES.map((repo) => (
                      <a
                        key={repo.url}
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start justify-between gap-3 rounded-lg border ruan-border ruan-surface-muted p-4 ruan-hover transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <GitHubIcon className="h-5 w-5 mt-0.5 shrink-0 ruan-text-heading" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold ruan-text-heading">
                                {repo.name}
                              </span>
                              <span className="text-xs ruan-text-muted">· {repo.role}</span>
                            </div>
                            <p className="text-xs ruan-text-muted mt-1 leading-relaxed">
                              {repo.description}
                            </p>
                            <div className="mt-1.5 font-mono text-[11px] ruan-accent-text truncate">
                              {repo.url}
                            </div>
                          </div>
                        </div>
                        <ExternalLink className="h-4 w-4 shrink-0 ruan-text-muted mt-0.5" />
                      </a>
                    ))}
                  </div>
                </section>

                <section className="pt-4 border-t ruan-border">
                  <h3 className="text-sm font-semibold ruan-text-heading mb-3">
                    Keyboard Shortcuts
                  </h3>
                  <div className="rounded-lg border ruan-border overflow-hidden divide-y ruan-divider">
                    {SHORTCUTS.map((item) => (
                      <div
                        key={item.keys}
                        className="flex items-center justify-between gap-4 px-3.5 py-2.5 ruan-surface-muted text-xs"
                      >
                        <span className="ruan-text-body">{item.action}</span>
                        <kbd className="font-mono text-[11px] rounded border ruan-border ruan-surface px-2 py-0.5 ruan-text-heading whitespace-nowrap shrink-0">
                          {item.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default SettingsModal;
