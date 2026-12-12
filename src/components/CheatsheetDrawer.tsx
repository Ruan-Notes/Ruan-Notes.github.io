import { Sparkles, X, ArrowUpRight } from 'lucide-react';
import type { NoteDocument, VaultManifest } from '../types/vault';
import { MarkdownNoteView } from './MarkdownNoteView';

interface CheatsheetDrawerProps {
  open: boolean;
  subjectName: string;
  doc: NoteDocument | null;
  loading: boolean;
  manifest: VaultManifest | null;
  isDark: boolean;
  localAssetUrls?: Record<string, string>;
  onClose: () => void;
  onOpenFullPage: (path: string) => void;
  onNavigateNote: (path: string, headingSlug?: string) => void;
}

export function CheatsheetDrawer({
  open,
  subjectName,
  doc,
  loading,
  manifest,
  isDark,
  localAssetUrls,
  onClose,
  onOpenFullPage,
  onNavigateNote,
}: CheatsheetDrawerProps) {
  if (!open) return null;

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-[440px] xl:static xl:w-[420px] shrink-0 flex flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950 shadow-xl xl:shadow-none">
      <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {subjectName} Cheat Sheet
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {doc && (
            <button
              type="button"
              onClick={() => onOpenFullPage(doc.path)}
              title="Open as full page"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap"
            >
              <span>Full View</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cheat sheet"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5">
        {loading ? (
          <div className="space-y-3">
            <div className="h-6 w-2/3 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
            <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
          </div>
        ) : doc ? (
          <MarkdownNoteView
            body={doc.body}
            currentPath={doc.path}
            sha256={doc.sha256}
            manifest={manifest}
            isDark={isDark}
            localAssetUrls={localAssetUrls}
            onNavigateNote={onNavigateNote}
          />
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No CHEATSHEET.md found for {subjectName}.
          </p>
        )}
      </div>
    </aside>
  );
}
