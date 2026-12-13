import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Database, FileText, Hash, Search, X } from 'lucide-react';
import type { SearchHit, VaultManifest } from '../types/vault';
import { formatNoteTitle } from '../utils/vaultLinks';
import { indexAllVaultNotes, searchVault } from '../utils/vaultClient';
import { HighlightText } from './HighlightText';

interface SearchModalProps {
  open: boolean;
  initialQuery?: string;
  manifest: VaultManifest | null;
  onClose: () => void;
  onSelectHit: (path: string, headingSlug?: string) => void;
}

const SUGGESTED_TERMS = ['Shockley', 'MOSFET', 'Nyquist', 'Bode', 'Op-Amp'] as const;

export function SearchModal({
  open,
  initialQuery,
  manifest,
  onClose,
  onSelectHit,
}: SearchModalProps) {
  const [query, setQuery] = useState(initialQuery ?? '');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [indexedCount, setIndexedCount] = useState(0);
  const [totalNotes, setTotalNotes] = useState(0);
  const [indexingAll, setIndexingAll] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      if (typeof initialQuery === 'string') {
        setQuery(initialQuery);
      }
      const timer = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [open, initialQuery]);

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
        setActiveIndex(0);
      } catch {
        // Ignore aborted requests
      } finally {
        setLoading(false);
      }
    }, 95);

    return () => {
      controller.abort();
      clearTimeout(debounce);
    };
  }, [open, query, subjectFilter, manifest]);

  useEffect(() => {
    if (!open || hits.length === 0) return;
    const el = resultsRef.current?.querySelector<HTMLElement>(`[data-modal-hit-idx="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, hits.length]);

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

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && hits.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % hits.length);
    } else if (e.key === 'ArrowUp' && hits.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter' && hits[activeIndex]) {
      e.preventDefault();
      const chosen = hits[activeIndex];
      onSelectHit(chosen.path, chosen.headingSlug);
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-3 sm:p-4 sm:pt-16 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Search library"
    >
      <div
        className="w-full max-w-2xl rounded-xl border ruan-border ruan-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Row */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 px-4 py-3 border-b ruan-border">
          <div className="flex flex-1 items-center gap-2.5 min-w-0">
            <Search className="h-4 w-4 ruan-text-subtle shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search chapters, formulas, or multi-word concepts..."
              className="flex-1 min-w-0 bg-transparent text-sm ruan-text-heading placeholder:opacity-55 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear query"
                className="rounded p-1 ruan-text-muted ruan-hover cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="Filter by subject"
              className="flex-1 sm:flex-none sm:max-w-[180px] rounded-md border ruan-border ruan-surface-muted px-2.5 py-1.5 text-xs ruan-text focus:outline-none"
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
              className="rounded-md p-1.5 ruan-text-muted ruan-hover cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Index status strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 ruan-surface-muted border-b ruan-border text-xs ruan-text-muted">
          <span className="tabular-nums">
            {totalNotes > 0 && indexedCount >= totalNotes
              ? `Full-text search ready · ${totalNotes} notes indexed`
              : `Full-text index: ${indexedCount}/${totalNotes} notes cached`}
          </span>
          <div className="flex items-center gap-3">
            {hits.length > 0 && (
              <span className="hidden sm:inline text-[11px] ruan-text-subtle">
                ↑↓ navigate · Enter open
              </span>
            )}
            {indexedCount < totalNotes && (
              <button
                type="button"
                disabled={indexingAll}
                onClick={handleIndexAll}
                className="inline-flex items-center gap-1.5 font-medium ruan-accent-text hover:opacity-80 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Database className="h-3.5 w-3.5" />
                <span>{indexingAll ? 'Indexing...' : 'Index Now'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Results */}
        <div ref={resultsRef} className="max-h-[60vh] overflow-y-auto divide-y ruan-divider">
          {!query.trim() ? (
            <div className="px-6 py-9 text-center space-y-3">
              <p className="text-sm ruan-text-muted">
                Search across chapter titles, headings, formulas, and explanations—even with slight typos.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {SUGGESTED_TERMS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setQuery(term);
                      inputRef.current?.focus();
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium ruan-btn cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          ) : loading && hits.length === 0 ? (
            <div className="px-6 py-8 text-center text-xs ruan-text-muted">
              Searching library...
            </div>
          ) : hits.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm ruan-text-muted">
              No matches found for &ldquo;{query}&rdquo;.
              {indexedCount < totalNotes && (
                <div className="mt-2 text-xs">
                  Tip: Wait a moment for background indexing or click &ldquo;Index Now&rdquo; above.
                </div>
              )}
            </div>
          ) : (
            hits.map((hit, idx) => {
              const selected = idx === activeIndex;
              const formattedTitle = formatNoteTitle(hit.name);
              return (
                <button
                  key={`${hit.path}-${idx}`}
                  type="button"
                  data-modal-hit-idx={idx}
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectHit(hit.path, hit.headingSlug);
                    onClose();
                  }}
                  className={`w-full flex items-start gap-3 px-4 py-3 text-left transition-colors cursor-pointer ${
                    selected ? 'ruan-nav-active' : 'ruan-hover'
                  }`}
                >
                  {hit.matchType === 'heading' ? (
                    <Hash className="h-4 w-4 mt-0.5 shrink-0 ruan-accent-text" />
                  ) : (
                    <FileText className="h-4 w-4 mt-0.5 shrink-0 ruan-text-subtle" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium ruan-text-heading">
                      <span className="truncate">
                        <HighlightText text={formattedTitle} terms={hit.matchedTerms} />
                      </span>
                      {hit.subject && (
                        <>
                          <span className="ruan-text-subtle shrink-0" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-normal ruan-text-muted truncate">
                            {hit.subject}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs ruan-text-muted line-clamp-2">
                      <HighlightText text={hit.snippet} terms={hit.matchedTerms} />
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
