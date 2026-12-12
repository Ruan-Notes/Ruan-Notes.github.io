import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  isAllowedOutboundGitHubUrl,
  isSafeInlineStyle,
  sanitizeSvgMarkup,
  validateAssetMagicBytes,
} from '../src/utils/security.js';
import { sanitizeHastNode } from '../src/utils/markdownCompiler.js';

test('isAllowedOutboundGitHubUrl strictly allows only HTTPS GitHub API and raw hosts', () => {
  assert.equal(
    isAllowedOutboundGitHubUrl('https://api.github.com/repos/priyankparan/Ruan-Annotations/git/trees/main'),
    true
  );
  assert.equal(
    isAllowedOutboundGitHubUrl('https://raw.githubusercontent.com/priyankparan/Ruan-Annotations/main/README.md'),
    true
  );
  assert.equal(isAllowedOutboundGitHubUrl('http://api.github.com/repos/a/b'), false);
  assert.equal(isAllowedOutboundGitHubUrl('https://user:pass@api.github.com/repos/a/b'), false);
  assert.equal(isAllowedOutboundGitHubUrl('https://api.github.com:8443/repos/a/b'), false);
  assert.equal(isAllowedOutboundGitHubUrl('https://api.github.com.evil.com/repos/a/b'), false);
  assert.equal(isAllowedOutboundGitHubUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedOutboundGitHubUrl('http://127.0.0.1:3000/health'), false);
  assert.equal(isAllowedOutboundGitHubUrl('file:///etc/passwd'), false);
});

test('validateAssetMagicBytes verifies real image headers and blocks spoofed payloads', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');
  const spoofedHtml = Buffer.from('<html><script>alert(1)</script></html>');

  assert.equal(validateAssetMagicBytes('.png', png), true);
  assert.equal(validateAssetMagicBytes('.jpg', jpg), true);
  assert.equal(validateAssetMagicBytes('.jpeg', jpg), true);
  assert.equal(validateAssetMagicBytes('.webp', webp), true);
  assert.equal(validateAssetMagicBytes('.svg', svg), true);

  assert.equal(validateAssetMagicBytes('.png', spoofedHtml), false);
  assert.equal(validateAssetMagicBytes('.jpg', png), false);
  assert.equal(validateAssetMagicBytes('.webp', spoofedHtml), false);
  assert.equal(validateAssetMagicBytes('.svg', spoofedHtml), false);
  assert.equal(validateAssetMagicBytes('.svg', Buffer.from('<svg>\0</svg>')), false);
});

test('sanitizeSvgMarkup strips scripts, event handlers, XXE doctypes, and unsafe URLs', () => {
  const maliciousSvg = [
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
    '<script>alert("xss")</script>',
    '<a xlink:href="javascript:alert(2)"><rect width="10" height="10" onclick="evil()"/></a>',
    '<foreignObject><div onclick="x()"><script>pwn()</script>Safe Label</div></foreignObject>',
    '<style>rect { width: expression(alert(3)); }</style>',
    '</svg>',
  ].join('\n');

  const safe = sanitizeSvgMarkup(maliciousSvg);
  assert.doesNotMatch(safe, /<!DOCTYPE/i);
  assert.doesNotMatch(safe, /<!ENTITY/i);
  assert.doesNotMatch(safe, /<script/i);
  assert.doesNotMatch(safe, /\bonload=/i);
  assert.doesNotMatch(safe, /\bonclick=/i);
  assert.doesNotMatch(safe, /javascript:/i);
  assert.doesNotMatch(safe, /expression\s*\(/i);
  assert.match(safe, /Safe Label/);
  assert.match(safe, /<rect/);
});

test('sanitizeHastNode enforces strict tag and attribute allowlist', () => {
  assert.equal(
    sanitizeHastNode({ type: 'element', tagName: 'script', properties: {}, children: [] }),
    null
  );
  assert.equal(
    sanitizeHastNode({ type: 'element', tagName: 'iframe', properties: { srcdoc: '<p>x</p>' }, children: [] }),
    null
  );
  assert.equal(
    sanitizeHastNode({ type: 'element', tagName: 'input', properties: { type: 'text' }, children: [] }),
    null
  );

  const sanitizedLink = sanitizeHastNode({
    type: 'element',
    tagName: 'a',
    properties: {
      href: 'javascript:alert(1)',
      onclick: 'evil()',
      style: 'background: url(javascript:alert(1))',
      className: ['ruan-extlink'],
    },
    children: [{ type: 'text', value: 'Click' }],
  });
  assert.ok(sanitizedLink);
  assert.equal(sanitizedLink.properties?.href, undefined);
  assert.equal(sanitizedLink.properties?.onclick, undefined);
  assert.equal(sanitizedLink.properties?.style, undefined);
  assert.deepEqual(sanitizedLink.properties?.className, ['ruan-extlink']);

  assert.equal(isSafeInlineStyle('height:1.2em;top:-0.2em;'), true);
  assert.equal(isSafeInlineStyle('width:expression(alert(1))'), false);
  assert.equal(isSafeInlineStyle('background:url(https://evil.test/x.png)'), false);
});

test('Express production server enforces strict CSP, security headers, CSRF guards, and payload limits', async () => {
  process.env.RUAN_NO_LISTEN = '1';
  process.env.RUAN_DISABLE_DISK_CACHE = '1';
  process.env.NODE_ENV = 'production';
  process.env.RUAN_NO_VITE = '1';

  const { createApp, validateSafeVaultPath } = await import('../server.js');
  assert.equal(validateSafeVaultPath('.git/config'), null);
  assert.equal(validateSafeVaultPath('Analog Electronics/..//secret'), null);
  assert.equal(validateSafeVaultPath('Analog Electronics/\u0007bell.md'), null);
  assert.equal(validateSafeVaultPath('__proto__/pollute.md'), null);

  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const healthResp = await fetch(`${base}/health`);
    assert.equal(healthResp.status, 200);

    // Verify strict CSP without unsafe-inline scripts
    const csp = healthResp.headers.get('content-security-policy') || '';
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(?:;|$)/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
    assert.doesNotMatch(csp, /'unsafe-eval'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);
    assert.match(csp, /frame-src 'none'/);

    // Verify security headers & iframe-preview compatibility
    assert.equal(healthResp.headers.get('x-powered-by'), null);
    assert.equal(healthResp.headers.get('x-frame-options'), null);
    assert.equal(healthResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthResp.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(healthResp.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.match(healthResp.headers.get('permissions-policy') || '', /camera=\(\)/);

    // CSRF protection: POST without X-Ruan-Request header is rejected
    const csrfNoHeader = await fetch(`${base}/api/sync`, { method: 'POST' });
    assert.equal(csrfNoHeader.status, 403);

    // CSRF protection: Cross-origin POST with forged Origin header is rejected
    const csrfCrossOrigin = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'X-Ruan-Request': '1',
      },
    });
    assert.equal(csrfCrossOrigin.status, 403);

    // Asset endpoint blocks unlisted manifest paths even if extension looks valid
    const unlistedAsset = await fetch(
      `${base}/api/asset?path=${encodeURIComponent('FakeSubject/assets/not-in-manifest.png')}`
    );
    assert.equal(unlistedAsset.status, 404);

    // Asset endpoint blocks hidden dotfiles and traversal
    const dotfileAsset = await fetch(
      `${base}/api/asset?path=${encodeURIComponent('.obsidian/assets/secret.png')}`
    );
    assert.equal(dotfileAsset.status, 400);

    // Oversized JSON payload (>64kb) returns clean 413 JSON with no stack trace
    const bigBody = JSON.stringify({ data: 'a'.repeat(80 * 1024) });
    const bigResp = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Ruan-Request': '1',
      },
      body: bigBody,
    });
    assert.equal(bigResp.status, 413);
    const bigJson = (await bigResp.json()) as { error?: string };
    assert.equal(bigJson.error, 'Request payload too large');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
