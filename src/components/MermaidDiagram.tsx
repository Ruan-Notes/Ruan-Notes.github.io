import { memo, useEffect, useId, useRef, useState } from 'react';

interface MermaidDiagramProps {
  code: string;
  isDark: boolean;
}

let initializedTheme: string | null = null;
const MAX_SVG_CACHE = 120;
const svgCache = new Map<string, string>();

function hashString(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function setCachedSvg(key: string, svg: string): void {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  } else if (svgCache.size >= MAX_SVG_CACHE) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
  svgCache.set(key, svg);
}

export const MermaidDiagram = memo(function MermaidDiagram({ code, isDark }: MermaidDiagramProps) {
  const rawId = useId();
  const diagramId = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const targetTheme = isDark ? 'dark' : 'neutral';
  const cacheKey = `${hashString(code)}:${targetTheme}`;

  const containerRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [svg, setSvg] = useState<string>(() => svgCache.get(cacheKey) || '');
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  // Sync cached SVG immediately when theme or code changes
  useEffect(() => {
    const cached = svgCache.get(cacheKey);
    if (cached) {
      setSvg(cached);
      setError(null);
    }
  }, [cacheKey]);

  // Gate rendering until diagram approaches viewport
  useEffect(() => {
    if (nearViewport || svgCache.has(cacheKey)) {
      setNearViewport(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '320px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [nearViewport, cacheKey]);

  useEffect(() => {
    if (!nearViewport) return;
    const cached = svgCache.get(cacheKey);
    if (cached) {
      setSvg(cached);
      setError(null);
      return;
    }

    let cancelled = false;

    async function renderDiagram() {
      try {
        const { default: mermaid } = await import('mermaid');
        if (initializedTheme !== targetTheme) {
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: targetTheme,
            fontFamily: 'Public Sans, system-ui, sans-serif',
          });
          initializedTheme = targetTheme;
        }

        const { svg: renderedSvg } = await mermaid.render(diagramId, code.trim());
        setCachedSvg(cacheKey, renderedSvg);
        if (!cancelled) {
          setSvg(renderedSvg);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to render diagram');
        }
      }
    }

    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [nearViewport, cacheKey, code, diagramId, targetTheme]);

  return (
    <div
      ref={containerRef}
      className="my-6 rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50 overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <span>Concept Map</span>
        <button
          type="button"
          onClick={() => setShowSource((prev) => !prev)}
          className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {showSource ? 'View Diagram' : 'View Source'}
        </button>
      </div>

      {showSource || error ? (
        <pre className="p-4 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
          <code>{code}</code>
        </pre>
      ) : svg ? (
        <div
          className="p-4 overflow-x-auto flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Rendering diagram...
        </div>
      )}
    </div>
  );
});

export default MermaidDiagram;
