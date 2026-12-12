import { memo, useEffect, useId, useRef, useState } from 'react';

interface MermaidDiagramProps {
  code: string;
  isDark: boolean;
}

let initializedTheme: string | null = null;
const MAX_SVG_CACHE = typeof window !== 'undefined' && window.innerWidth < 1024 ? 40 : 100;
const svgCache = new Map<string, string>();

export function clearMermaidSvgCache(): void {
  svgCache.clear();
}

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
  const targetTheme = isDark ? 'mono-dark' : 'mono-light';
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
            theme: 'base',
            fontFamily: 'Public Sans, system-ui, sans-serif',
            themeVariables: isDark
              ? {
                  darkMode: true,
                  background: '#000000',
                  mainBkg: '#060607',
                  primaryColor: '#0e0e11',
                  primaryTextColor: '#f4f4f5',
                  primaryBorderColor: '#3f3f46',
                  secondaryColor: '#000000',
                  tertiaryColor: '#141416',
                  lineColor: '#a1a1aa',
                  textColor: '#f4f4f5',
                }
              : {
                  darkMode: false,
                  background: '#ffffff',
                  mainBkg: '#fafafa',
                  primaryColor: '#f4f4f5',
                  primaryTextColor: '#18181b',
                  primaryBorderColor: '#71717a',
                  secondaryColor: '#ffffff',
                  tertiaryColor: '#efefef',
                  lineColor: '#52525b',
                  textColor: '#18181b',
                },
          });
          initializedTheme = targetTheme;
        }

        const { svg: rawSvg } = await mermaid.render(diagramId, code.trim());
        const { sanitizeSvgMarkup } = await import('../utils/security');
        const renderedSvg = sanitizeSvgMarkup(rawSvg);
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
      className="my-6 rounded-lg border ruan-border ruan-surface-muted overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-2 border-b ruan-border text-xs ruan-text-muted">
        <span>Concept Map</span>
        <button
          type="button"
          onClick={() => setShowSource((prev) => !prev)}
          className="font-medium ruan-text hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          {showSource ? 'View Diagram' : 'View Source'}
        </button>
      </div>

      {showSource || error ? (
        <pre className="p-4 text-xs font-mono ruan-text overflow-x-auto leading-relaxed">
          <code>{code}</code>
        </pre>
      ) : svg ? (
        <div
          className="ruan-mermaid p-4 overflow-x-auto flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="p-6 text-center text-xs ruan-text-muted">
          Rendering diagram...
        </div>
      )}
    </div>
  );
});

export default MermaidDiagram;
