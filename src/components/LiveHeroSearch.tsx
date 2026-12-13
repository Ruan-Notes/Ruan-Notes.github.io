import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, FileText, Hash, Search, X } from 'lucide-react';
import type { SearchHit, VaultManifest } from '../types/vault';
import { formatNoteTitle } from '../utils/vaultLinks';
import { searchVault } from '../utils/vaultClient';
import { HighlightText } from './HighlightText';

interface LiveHeroSearchProps {
  manifest: VaultManifest | null;
  onSelectHit: (path: string, headingSlug?: string) => void;
  onOpenFullSearch: (initialQuery?: string) => void;
}

const QUICK_TOPICS = ['Shockley', 'MOSFET', 'Nyquist', 'Bode', 'Maxwell'] as const;

export function LiveHeroSearch({
  manifest,
  onSelectHit,
  onOpenFullSearch,
}: LiveHeroSearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [indexedInfo, setIndexedInfo] = useState<{ indexed: number; total: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setLoading(false);
      setActiveIndex(0);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchVault(trimmed, '', manifest, controller.signal);
        setHits(res.hits.slice(0, 8));
        setIndexedInfo({ indexed: res.indexedCount, total: res.totalNotes });
        setActiveIndex(0);
      } catch {
        // Ignore aborted requests
      } finally {
        setLoading(false);
      }
    }, 90);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, manifest]);

  useEffect(() => {
    if (!open || hits.length === 0) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-hero-hit-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, hits.length]);

  const handleChooseHit = (hit: SearchHit) => {
    setOpen(false);
    onSelectHit(hit.path, hit.headingSlug);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (!open) setOpen(true);
      if (hits.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % hits.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (hits.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
      }
    } else if (e.key === 'Enter') {
      if (open && hits[activeIndex]) {
        e.preventDefault();
        handleChooseHit(hits[activeIndex]);
      } else if (query.trim()) {
        e.preventDefault();
        setOpen(false);
        onOpenFullSearch(query.trim());
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const trimmedQuery = query.trim();

  return (
    <div ref={containerRef} className="relative flex-1 sm:max-w-sm">
      <div
        className={`flex items-center gap-2 rounded-md border px-3 py-2.5 ruan-surface transition-colors ${
          open ? 'ruan-border-strong' : 'ruan-border'
        }`}
      >
        <Search className="h-4 w-4 ruan-text-subtle shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search chapters, formulas, topics..."
          aria-label="Search chapters, formulas, or topics"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          role="combobox"
          aria-autocomplete="list"
          className="w-full min-w-0 bg-transparent text-xs sm:text-sm ruan-text-heading placeholder:opacity-60 focus:outline-none"
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setHits([]);
              inputRef.current?.focus();
            }}
            aria-label="Clear search query"
            className="rounded p-0.5 ruan-text-muted ruan-hover shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpenFullSearch(trimmedQuery || undefined);
          }}
          aria-label="Open full search dialog"
          title="Full search (⌘K)"
          className="rounded border ruan-border ruan-surface-muted px-1.5 py-0.5 font-mono text-[10px] ruan-text-muted hover:opacity-80 shrink-0 cursor-pointer"
        >
          ⌘K
        </button>
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Live search results"
          className="absolute left-0 right-0 sm:right-auto sm:w-[520px] sm:max-w-[calc(100vw-2rem)] mt-2 z-40 rounded-xl border ruan-border ruan-surface shadow-2xl overflow-hidden"
        >
          {!trimmedQuery ? (
            <div className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium ruan-text-muted">
                <span>Quick Concepts</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullSearch();
                  }}
                  className="ruan-accent-text hover:opacity-80 cursor-pointer"
                >
                  Filter by subject →
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => {
                      setQuery(topic);
                      inputRef.current?.focus();
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium ruan-btn cursor-pointer"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          ) : loading && hits.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs ruan-text-muted">
              Searching library...
            </div>
          ) : hits.length === 0 ? (
            <div className="px-4 py-6 text-center space-y-2">
              <p className="text-xs ruan-text-muted">
                No matches for &ldquo;{trimmedQuery}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenFullSearch(trimmedQuery);
                }}
                className="text-xs font-medium ruan-accent-text hover:opacity-80 cursor-pointer"
              >
                Open full search &amp; subject filters →
              </button>
            </div>
          ) : (
            <>
              <div ref={listRef} className="max-h-[300px] overflow-y-auto divide-y ruan-divider">
                {hits.map((hit, idx) => {
                  const selected = idx === activeIndex;
                  const formattedTitle = formatNoteTitle(hit.name);
                  return (
                    <button
                      key={`${hit.path}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-hero-hit-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChooseHit(hit)}
                      className={`w-full flex items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        selected ? 'ruan-nav-active' : 'ruan-hover'
                      }`}
                    >
                      {hit.matchType === 'heading' ? (
                        <Hash className="h-3.5 w-3.5 mt-0.5 shrink-0 ruan-accent-text" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 mt-0.5 shrink-0 ruan-text-subtle" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold ruan-text-heading">
                          <span className="truncate">
                            <HighlightText text={formattedTitle} terms={hit.matchedTerms} />
                          </span>
                          {hit.subject && (
                            <>
                              <span className="ruan-text-subtle shrink-0" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[11px] font-normal ruan-text-muted truncate">
                                {hit.subject}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] ruan-text-muted line-clamp-1">
                          <HighlightText text={hit.snippet} terms={hit.matchedTerms} />
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 px-3.5 py-2 border-t ruan-border ruan-surface-muted text-[11px] ruan-text-muted">
                <span className="tabular-nums truncate">
                  {indexedInfo && indexedInfo.total > 0
                    ? `${indexedInfo.indexed}/${indexedInfo.total} indexed`
                    : 'Use ↑↓ and Enter'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullSearch(trimmedQuery);
                  }}
                  className="inline-flex items-center gap-1 font-medium ruan-accent-text hover:opacity-80 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>All results</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
