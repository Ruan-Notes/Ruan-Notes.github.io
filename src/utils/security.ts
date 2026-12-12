const ALLOWED_GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);

/**
 * Verifies an outbound URL strictly targets an allowlisted GitHub HTTPS host
 * with no embedded credentials or non-standard port.
 */
export function isAllowedOutboundGitHubUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    return ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const MAX_PATH_LENGTH = 512;
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;

/**
 * Validates and normalizes a vault-relative file path against traversal,
 * control characters, hidden dotfiles, and prototype keys.
 */
export function validateSafeVaultPath(rawPath: string): string | null {
  if (typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.length > MAX_PATH_LENGTH) {
    return null;
  }
  if (CONTROL_CHAR_REGEX.test(rawPath)) {
    return null;
  }
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!normalized || normalized.includes('..') || normalized.includes('//')) {
    return null;
  }
  const segments = normalized.split('/');
  if (
    segments.some(
      (seg) =>
        !seg ||
        seg === '.' ||
        seg === '..' ||
        seg.startsWith('.') ||
        seg === '__proto__' ||
        seg === 'constructor' ||
        seg === 'prototype'
    )
  ) {
    return null;
  }
  return normalized;
}

/**
 * Validates binary magic bytes (or SVG root structure) against the expected file extension.
 */
export function validateAssetMagicBytes(ext: string, data: Uint8Array): boolean {
  const lowerExt = ext.toLowerCase();
  if (data.length === 0) return false;

  if (lowerExt === '.png') {
    return (
      data.length >= 8 &&
      data[0] === 0x89 &&
      data[1] === 0x50 &&
      data[2] === 0x4e &&
      data[3] === 0x47 &&
      data[4] === 0x0d &&
      data[5] === 0x0a &&
      data[6] === 0x1a &&
      data[7] === 0x0a
    );
  }

  if (lowerExt === '.jpg' || lowerExt === '.jpeg') {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }

  if (lowerExt === '.webp') {
    if (data.length < 12) return false;
    const riff = String.fromCharCode(data[0], data[1], data[2], data[3]);
    const webp = String.fromCharCode(data[8], data[9], data[10], data[11]);
    return riff === 'RIFF' && webp === 'WEBP';
  }

  if (lowerExt === '.svg') {
    const head = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 2048)));
    if (head.includes('\u0000')) return false;
    return /<svg[\s>]/i.test(head);
  }

  return false;
}

/**
 * Strips executable elements, inline event handlers, and unsafe URLs from SVG markup.
 * Used as defense-in-depth on both server-proxied SVG assets and client Mermaid renders.
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  if (!rawSvg) return '';

  let cleaned = rawSvg
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|applet|audio|video|form|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|base|set|animateTransform|animate)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s+((?:xlink:)?href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*'|[^\s>]*(?:javascript|vbscript):[^\s>]*)/gi,
      ''
    )
    .replace(/expression\s*\(/gi, 'blocked(')
    .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data\s*:\s*text\/html):/gi, 'url(blocked:');

  cleaned = cleaned.replace(
    /(<foreignObject\b[^>]*>)([\s\S]*?)(<\/foreignObject>)/gi,
    (_m, open: string, inner: string, close: string) => {
      const safeInner = inner
        .replace(/<\s*(script|iframe|object|embed|form|input|button|textarea|select|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
        .replace(/<\s*(script|iframe|object|embed|form|input|button|link|meta)\b[^>]*\/?>/gi, '')
        .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      return `${open}${safeInner}${close}`;
    }
  );

  return cleaned;
}

/**
 * Validates whether a CSS style string is safe (allows KaTeX layout styling while
 * blocking CSS script execution vectors and external URL imports).
 */
export function isSafeInlineStyle(styleValue: string): boolean {
  const lower = styleValue.toLowerCase();
  if (
    lower.includes('expression(') ||
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('url(') ||
    lower.includes('@import') ||
    lower.includes('behavior:') ||
    lower.includes('-moz-binding')
  ) {
    return false;
  }
  return true;
}
