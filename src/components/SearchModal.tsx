import { useEffect, useRef, useState } from 'react';
import { Database, FileText, Hash, Search, X } from 'lucide-react';
import type { SearchHit, VaultManifest } from '../types/vault';
import { formatNoteTitle } from '../utils/vaultLinks';
import { indexAllVaultNotes, searchVault } from '../utils/vaultClient';

interface SearchModalProps {
  open: boolean;
  manifest: VaultManifest | null;
  onClose: () => void;
  onSelectHit: (path: string, headingSlug?: string) => void;
}

export function SearchModal({
  open,
  manifest,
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

    const controller = new AbortController();
    const debounce = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await searchVault(query, subjectFilter, manifest, controller.signal);
        setHits(data.hits);
        setIndexedCount(data.indexedCount);
        setTotalNotes(data.totalNotes);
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
  }, [open, query, subjectFilter, manifest]);

  const handleIndexAll = async () => {
    setIndexingAll(true);
    try {
      const data = await indexAllVaultNotes(manifest);
      setIndexedCount(data.indexed);
      setTotalNotes(data.total);
      if (query.trim()) {
        const sData = await searchVault(query, subjectFilter, manifest);
        setHits(sData.hits);
      }
    } finally {
      setIndexingAll(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-4 sm:pt-16 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border ruan-border ruan-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 px-4 py-3 border-b ruan-border">
          <Search className="h-4 w-4 ruan-text-subtle shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapters, formulas, topics, or concepts..."
            className="flex-1 bg-transparent text-sm ruan-text-heading placeholder:opacity-55 focus:outline-none"
          />
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter by subject"
            className="hidden sm:block max-w-[170px] rounded-md border ruan-border ruan-surface-muted px-2 py-1 text-xs ruan-text focus:outline-none"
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
            className="rounded-md p-1 ruan-text-muted ruan-hover cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Index status strip */}
        <div className="flex items-center justify-between gap-4 px-4 py-2 ruan-surface-muted border-b ruan-border text-xs ruan-text-muted">
          <span className="tabular-nums">
            Full-text index: {indexedCount}/{totalNotes} notes cached
          </span>
          {indexedCount < totalNotes && (
            <button
              type="button"
              disabled={indexingAll}
              onClick={handleIndexAll}
              className="inline-flex items-center gap-1.5 font-medium ruan-accent-text hover:opacity-80 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{indexingAll ? 'Indexing library...' : 'Index All Notes for Full-Text Search'}</span>
            </button>
          )}
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto divide-y ruan-divider">
          {!query.trim() ? (
            <div className="px-6 py-10 text-center text-sm ruan-text-muted">
              Type a keyword like <span className="font-mono ruan-text-heading">Shockley</span>,{' '}
              <span className="font-mono ruan-text-heading">MOSFET</span>, or{' '}
              <span className="font-mono ruan-text-heading">Nyquist</span> to search across the library.
            </div>
          ) : loading ? (
            <div className="px-6 py-8 text-center text-xs ruan-text-muted">
              Searching library...
            </div>
          ) : hits.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm ruan-text-muted">
              No matches found for &ldquo;{query}&rdquo;.
              {indexedCount < totalNotes && (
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
                className="w-full flex items-start gap-3 px-4 py-3 text-left ruan-hover transition-colors cursor-pointer"
              >
                {hit.matchType === 'heading' ? (
                  <Hash className="h-4 w-4 mt-0.5 shrink-0 ruan-accent-text" />
                ) : (
                  <FileText className="h-4 w-4 mt-0.5 shrink-0 ruan-text-subtle" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium ruan-text-heading">
                    <span className="truncate">{formatNoteTitle(hit.name)}</span>
                    {hit.subject && (
                      <>
                        <span className="ruan-text-subtle" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-normal ruan-text-muted truncate">
                          {hit.subject}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs ruan-text-muted line-clamp-2">{hit.snippet}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
