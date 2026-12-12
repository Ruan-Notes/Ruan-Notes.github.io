import { compileMarkdownToSections, type CompiledSection } from '../utils/markdownCompiler';

export interface CompileWorkerRequest {
  requestId: number;
  cacheKey: string;
  markdown: string;
  currentPath: string;
}

export interface CompileWorkerResponse {
  requestId: number;
  cacheKey: string;
  sections?: CompiledSection[];
  error?: string;
}

self.onmessage = (event: MessageEvent<CompileWorkerRequest>) => {
  const { requestId, cacheKey, markdown, currentPath } = event.data;
  try {
    const sections = compileMarkdownToSections(markdown, currentPath);
    const response: CompileWorkerResponse = {
      requestId,
      cacheKey,
      sections,
    };
    self.postMessage(response);
  } catch (err) {
    const response: CompileWorkerResponse = {
      requestId,
      cacheKey,
      error: err instanceof Error ? err.message : 'Failed to parse markdown',
    };
    self.postMessage(response);
  }
};
