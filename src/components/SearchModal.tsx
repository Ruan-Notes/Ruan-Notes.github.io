import { useEffect, useRef, useState } from 'react';
import { Database, FileText, Hash, Search, X } from 'lucide-react';
import type { SearchHit, VaultManifest } from '../types/vault';
import { formatNoteTitle } from '../utils/vaultLinks';

interface SearchModalProps {
  open: boolean;
  manifest: VaultManifest | null;
  localNotes?: Map<string, string> | null;
  onClose: () => void;
  onSelectHit: (path: string, headingSlug?: string) => void;
}

export function SearchModal({
  open,
  manifest,
  localNotes,
  onClose,
  onSelectHit,
}: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [indexedCount, setIndexedCount] = useState(0);
  const [totalNotes, setTotalNotes] = useState(0);
  const [indexingAll, setIndexingAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    // Local vault search mode when user imported a local folder
    if (localNotes) {
      const q = query.trim().toLowerCase();
      setTotalNotes(localNotes.size);
      setIndexedCount(localNotes.size);
      if (!q) {
        setHits([]);
        return;
      }

      const localHits: SearchHit[] = [];
      for (const [notePath, content] of localNotes.entries()) {
        if (subjectFilter && !notePath.startsWith(`${subjectFilter}/`)) continue;
        const name = notePath.split('/').pop() || notePath;
        const subject = notePath.includes('/') ? notePath.split('/')[0] : null;
        if (name.toLowerCase().includes(q) || notePath.toLowerCase().includes(q)) {
          localHits.push({ path: notePath, name, subject, matchType: 'title', snippet: notePath });
        } else {
          const idx = content.toLowerCase().indexOf(q);
          if (idx !== -1) {
            const start = Math.max(0, idx - 50);
            const end = Math.min(content.length, idx + q.length + 100);
            localHits.push({
              path: notePath,
              name,
              subject,
              matchType: 'content',
              snippet: content.slice(start, end).replace(/\s+/g, ' ').trim(),
            });
          }
        }
        if (localHits.length >= 50) break;
      }
      setHits(localHits);
      return;
    }

    const controller = new AbortController();
    const debounce = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ q: query });
        if (subjectFilter) params.set('subject', subjectFilter);
        const resp = await fetch(`/api/search?${params.toString()}`, { signal: controller.signal });
        if (resp.ok) {
          const data = (await resp.json()) as {
            hits: SearchHit[];
            indexedCount: number;
            totalNotes: number;
          };
          setHits(data.hits);
          setIndexedCount(data.indexedCount);
          setTotalNotes(data.totalNotes);
        }
      } catch {
        // Ignore aborted requests
      } finally {
        setLoading(false);
      }
    }, 120);

    return () => {
      controller.abort();
      clearTimeout(debounce);
    };
  }, [open, query, subjectFilter, localNotes]);

  const handleIndexAll = async () => {
    setIndexingAll(true);
    try {
      const resp = await fetch('/api/search/index', { method: 'POST' });
      if (resp.ok) {
        const data = (await resp.json()) as { indexed: number; total: number };
        setIndexedCount(data.indexed);
        setTotalNotes(data.total);
        // Trigger re-search if query exists
        if (query.trim()) {
          const params = new URLSearchParams({ q: query });
          if (subjectFilter) params.set('subject', subjectFilter);
          const sResp = await fetch(`/api/search?${params.toString()}`);
          if (sResp.ok) {
            const sData = (await sResp.json()) as { hits: SearchHit[] };
            setHits(sData.hits);
          }
        }
      }
    } finally {
      setIndexingAll(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 p-4 sm:pt-16 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapters, formulas, topics, or concepts..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter by subject"
            className="hidden sm:block max-w-[170px] rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 focus:outline-none"
          >
            <option value="">All Subjects</option>
            {manifest?.subjects.map((sub) => (
              <option key={sub.name} value={sub.name}>
                {sub.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Index status strip */}
        <div className="flex items-center justify-between gap-4 px-4 py-2 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Full-text index: {indexedCount}/{totalNotes} notes cached
          </span>
          {!localNotes && indexedCount < totalNotes && (
            <button
              type="button"
              disabled={indexingAll}
              onClick={handleIndexAll}
              className="inline-flex items-center gap-1.5 font-medium text-sky-700 hover:text-sky-800 disabled:opacity-50 dark:text-sky-400 dark:hover:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{indexingAll ? 'Indexing vault...' : 'Index All Notes for Full-Text Search'}</span>
            </button>
          )}
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {!query.trim() ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Type a keyword like <span className="font-mono text-slate-700 dark:text-slate-200">Shockley</span>,{' '}
              <span className="font-mono text-slate-700 dark:text-slate-200">MOSFET</span>, or{' '}
              <span className="font-mono text-slate-700 dark:text-slate-200">Nyquist</span> to search across the vault.
            </div>
          ) : loading ? (
            <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Searching vault...
            </div>
          ) : hits.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matches found for &ldquo;{query}&rdquo;.
              {!localNotes && indexedCount < totalNotes && (
                <div className="mt-2 text-xs">
                  Tip: Click &ldquo;Index All Notes&rdquo; above to search inside unread note bodies.
                </div>
              )}
            </div>
          ) : (
            hits.map((hit, idx) => (
              <button
                key={`${hit.path}-${idx}`}
                type="button"
                onClick={() => {
                  onSelectHit(hit.path, hit.headingSlug);
                  onClose();
                }}
                className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              >
                {hit.matchType === 'heading' ? (
                  <Hash className="h-4 w-4 mt-0.5 shrink-0 text-sky-600 dark:text-sky-400" />
                ) : (
                  <FileText className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span className="truncate">{formatNoteTitle(hit.name)}</span>
                    {hit.subject && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400 truncate">
                          {hit.subject}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {hit.snippet}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
