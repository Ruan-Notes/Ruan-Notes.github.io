import React, { Suspense, lazy, memo, useCallback, useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { VaultManifest } from '../types/vault';
import type { CompiledBlock, CompiledSection } from '../utils/markdownCompiler';
import {
  compileMarkdownAsync,
  getCompiledFromCache,
  makeNoteCacheKey,
} from '../utils/markdownClient';
import { resolveWikiLinkTarget } from '../utils/vaultLinks';

const MermaidDiagram = lazy(() => import('./MermaidDiagram'));

interface MarkdownNoteViewProps {
  body: string;
  currentPath: string;
  sha256: string;
  manifest: VaultManifest | null;
  isDark: boolean;
  localAssetUrls?: Record<string, string>;
  onNavigateNote: (path: string, headingSlug?: string) => void;
  onRendered?: () => void;
}

const VaultFigure = memo(function VaultFigure({
  src,
  alt,
  localAssetUrls,
}: {
  src: string;
  alt: string;
  localAssetUrls?: Record<string, string>;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const imageUrl = !src
    ? ''
    : (localAssetUrls?.[src] ??
      (src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:')
        ? src
        : `/api/asset?path=${encodeURIComponent(src)}`));

  if (failed || !imageUrl) {
    return (
      <span className="my-5 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center dark:border-slate-700 dark:bg-slate-900/40">
        <ImageOff className="h-5 w-5 text-slate-400 dark:text-slate-500" />
        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
          {alt || 'Figure Asset'}
        </span>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {src} (not yet added to vault)
        </span>
      </span>
    );
  }

  return (
    <span className="my-6 block overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-white/95">
      <img
        src={imageUrl}
        alt={alt || 'Vault Figure'}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="mx-auto max-h-[480px] w-auto object-contain p-3"
      />
    </span>
  );
});

const HtmlBlock = memo(function HtmlBlock({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
});

const CompiledSectionView = memo(function CompiledSectionView({
  section,
  isDark,
  localAssetUrls,
}: {
  section: CompiledSection;
  isDark: boolean;
  localAssetUrls?: Record<string, string>;
}) {
  return (
    <section className="ruan-section">
      {section.blocks.map((block: CompiledBlock) => {
        if (block.kind === 'html') {
          return <HtmlBlock key={block.id} html={block.html} />;
        }
        if (block.kind === 'mermaid') {
          return (
            <Suspense
              key={block.id}
              fallback={
                <div className="my-6 rounded-lg border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Loading diagram renderer...
                </div>
              }
            >
              <MermaidDiagram code={block.code} isDark={isDark} />
            </Suspense>
          );
        }
        return (
          <VaultFigure
            key={block.id}
            src={block.src}
            alt={block.alt}
            localAssetUrls={localAssetUrls}
          />
        );
      })}
    </section>
  );
});

export const MarkdownNoteView = memo(function MarkdownNoteView({
  body,
  currentPath,
  sha256,
  manifest,
  isDark,
  localAssetUrls,
  onNavigateNote,
  onRendered,
}: MarkdownNoteViewProps) {
  const cacheKey = makeNoteCacheKey(currentPath, sha256);
  const [sections, setSections] = useState<CompiledSection[] | null>(() =>
    getCompiledFromCache(cacheKey)
  );
  const [compileError, setCompileError] = useState<string | null>(null);

  useEffect(() => {
    const syncCached = getCompiledFromCache(cacheKey);
    if (syncCached) {
      setSections(syncCached);
      setCompileError(null);
      return;
    }

    let cancelled = false;
    setCompileError(null);

    compileMarkdownAsync(body, currentPath, sha256)
      .then((compiled) => {
        if (!cancelled) {
          setSections(compiled);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCompileError(err instanceof Error ? err.message : 'Unable to render note');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [body, currentPath, sha256, cacheKey]);

  useEffect(() => {
    if (sections && onRendered) {
      onRendered();
    }
  }, [sections, onRendered]);

  const handleContainerClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const eventTarget = event.target as HTMLElement | null;

      const copyBtn = eventTarget?.closest<HTMLButtonElement>('button[data-copy-text]');
      if (copyBtn) {
        const text = copyBtn.getAttribute('data-copy-text');
        if (text && navigator.clipboard?.writeText) {
          const originalLabel = copyBtn.dataset.originalLabel || copyBtn.textContent || 'Copy';
          copyBtn.dataset.originalLabel = originalLabel;
          void navigator.clipboard.writeText(text).then(() => {
            copyBtn.textContent = 'Copied';
            copyBtn.setAttribute('data-copied', 'true');
            setTimeout(() => {
              copyBtn.textContent = originalLabel;
              copyBtn.removeAttribute('data-copied');
            }, 1500);
          });
        }
        return;
      }

      const target = eventTarget?.closest('a');
      if (!target) return;

      const wikiTarget = target.getAttribute('data-wikilink');
      if (wikiTarget !== null) {
        event.preventDefault();
        const resolved = resolveWikiLinkTarget(wikiTarget, currentPath, manifest);
        if (resolved) {
          onNavigateNote(resolved.path, resolved.headingSlug);
        }
        return;
      }

      const anchorSlug = target.getAttribute('data-anchor');
      if (anchorSlug !== null) {
        event.preventDefault();
        onNavigateNote(currentPath, anchorSlug);
      }
    },
    [currentPath, manifest, onNavigateNote]
  );

  if (compileError) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
        {compileError}
      </div>
    );
  }

  if (!sections) {
    return (
      <div className="space-y-4 py-2">
        <div className="h-8 w-2/3 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
        <div className="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
        <div className="h-32 w-full rounded bg-slate-100 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="prose-ruan max-w-none" onClick={handleContainerClick}>
      {sections.map((section) => (
        <CompiledSectionView
          key={section.id}
          section={section}
          isDark={isDark}
          localAssetUrls={localAssetUrls}
        />
      ))}
    </div>
  );
});
