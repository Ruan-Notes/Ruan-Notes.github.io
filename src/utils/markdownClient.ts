import type { CompiledSection } from './markdownCompiler';
import type { CompileWorkerRequest, CompileWorkerResponse } from '../workers/markdown.worker';

const MAX_COMPILED_CACHE =
  typeof window !== 'undefined' && window.innerWidth < 1024 ? 16 : 36;
const compiledCache = new Map<string, CompiledSection[]>();

let workerInstance: Worker | null = null;
let workerDisabled = false;
let visibilityHookAttached = false;
let nextRequestId = 1;
const pendingRequests = new Map<
  number,
  {
    cacheKey: string;
    markdown: string;
    currentPath: string;
    resolve: (sections: CompiledSection[]) => void;
    reject: (err: Error) => void;
  }
>();

function attachVisibilityCleanup(): void {
  if (visibilityHookAttached || typeof document === 'undefined') return;
  visibilityHookAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && workerInstance && pendingRequests.size === 0) {
      workerInstance.terminate();
      workerInstance = null;
    }
  });
}

async function compileOnMainThread(
  markdown: string,
  currentPath: string,
  cacheKey: string
): Promise<CompiledSection[]> {
  const { compileMarkdownToSections } = await import('./markdownCompiler');
  const sections = compileMarkdownToSections(markdown, currentPath);
  setCompiledCache(cacheKey, sections);
  return sections;
}

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/markdown.worker.ts', import.meta.url), {
        type: 'module',
      });
      attachVisibilityCleanup();
    } catch {
      workerDisabled = true;
      return null;
    }

    workerInstance.onmessage = (event: MessageEvent<CompileWorkerResponse>) => {
      const { requestId, cacheKey, sections, error } = event.data;
      const pending = pendingRequests.get(requestId);
      if (!pending) return;
      pendingRequests.delete(requestId);

      if (error || !sections) {
        pending.reject(new Error(error || 'Markdown compilation failed'));
        return;
      }

      setCompiledCache(cacheKey, sections);
      pending.resolve(sections);
    };

    workerInstance.onerror = () => {
      workerDisabled = true;
      const failed = Array.from(pendingRequests.entries());
      pendingRequests.clear();
      workerInstance?.terminate();
      workerInstance = null;

      for (const [, pending] of failed) {
        void compileOnMainThread(pending.markdown, pending.currentPath, pending.cacheKey)
          .then(pending.resolve)
          .catch((err: unknown) =>
            pending.reject(err instanceof Error ? err : new Error('Markdown compilation failed'))
          );
      }
    };
  }
  return workerInstance;
}

export function getCompiledFromCache(cacheKey: string): CompiledSection[] | null {
  const hit = compiledCache.get(cacheKey);
  if (!hit) return null;
  compiledCache.delete(cacheKey);
  compiledCache.set(cacheKey, hit);
  return hit;
}

export function clearCompiledCache(): void {
  compiledCache.clear();
}

function setCompiledCache(cacheKey: string, sections: CompiledSection[]): void {
  if (compiledCache.has(cacheKey)) {
    compiledCache.delete(cacheKey);
  } else if (compiledCache.size >= MAX_COMPILED_CACHE) {
    const oldest = compiledCache.keys().next().value;
    if (oldest !== undefined) {
      compiledCache.delete(oldest);
    }
  }
  compiledCache.set(cacheKey, sections);
}

export function makeNoteCacheKey(path: string, sha256: string): string {
  return `${path}::${sha256}`;
}

export async function compileMarkdownAsync(
  markdown: string,
  currentPath: string,
  sha256: string
): Promise<CompiledSection[]> {
  const cacheKey = makeNoteCacheKey(currentPath, sha256);
  const cached = getCompiledFromCache(cacheKey);
  if (cached) return cached;

  const worker = getWorker();
  if (!worker) {
    return compileOnMainThread(markdown, currentPath, cacheKey);
  }

  return new Promise<CompiledSection[]>((resolve, reject) => {
    const requestId = nextRequestId++;
    pendingRequests.set(requestId, { cacheKey, markdown, currentPath, resolve, reject });
    const payload: CompileWorkerRequest = {
      requestId,
      cacheKey,
      markdown,
      currentPath,
    };
    worker.postMessage(payload);
  });
}
