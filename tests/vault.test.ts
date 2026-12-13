import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  buildManifestFromTree,
  extractNoteHeadings,
  formatHeadingDisplayText,
  formatNoteTitle,
  parseNoteDocument,
  preprocessObsidianMarkdown,
  resolveAssetRelativePath,
  resolveWikiLinkTarget,
  slugifyHeading,
} from '../src/utils/vaultLinks.js';
import { compileMarkdownToSections } from '../src/utils/markdownCompiler.js';
import {
  searchVaultRecords,
  splitHighlightSegments,
  tokenizeSearchQuery,
  type SearchableNoteRecord,
} from '../src/utils/searchEngine.js';
import { FALLBACK_MANIFEST } from '../src/data/fallbackVault.js';

test('slugifyHeading strips formatting and inline LaTeX cleanly', () => {
  assert.equal(
    slugifyHeading('1.1 PN Junction Diode $I\\text{-}V$ Characteristic'),
    '11-pn-junction-diode-characteristic'
  );
  assert.equal(slugifyHeading('2.6 Tunnel Diode (Negative Resistance)'), '26-tunnel-diode-negative-resistance');
});

test('formatNoteTitle formats special filenames and numbered chapters', () => {
  assert.equal(formatNoteTitle('INDEX.md'), 'Syllabus Index');
  assert.equal(formatNoteTitle('CHEATSHEET.md'), 'Cheat Sheet');
  assert.equal(formatNoteTitle('01-Diode-Fundamentals.md'), '01. Diode Fundamentals');
});

test('resolveAssetRelativePath resolves relative ./assets paths', () => {
  assert.equal(
    resolveAssetRelativePath('./assets/Figure-1.1.png', 'Analog Electronics/01-Diode.md'),
    'Analog Electronics/assets/Figure-1.1.png'
  );
  assert.equal(
    resolveAssetRelativePath('https://example.com/img.png', 'Analog Electronics/01-Diode.md'),
    'https://example.com/img.png'
  );
});

test('resolveWikiLinkTarget resolves same-subject, cross-subject, and heading links', () => {
  const sameSub = resolveWikiLinkTarget(
    '02-Special-Purpose-Diodes#2.1 Zener Diode',
    'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md',
    FALLBACK_MANIFEST
  );
  assert.deepEqual(sameSub, {
    path: 'Analog Electronics/02-Special-Purpose-Diodes.md',
    headingSlug: '21-zener-diode',
  });

  const localHeading = resolveWikiLinkTarget(
    '#1.2 Diode Equation',
    'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md',
    FALLBACK_MANIFEST
  );
  assert.deepEqual(localHeading, {
    path: 'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md',
    headingSlug: '12-diode-equation',
  });
});

test('preprocessObsidianMarkdown skips inline code and fenced blocks', () => {
  const input = [
    'See [[02-Special-Purpose-Diodes|Next]] and `[[literal]]`.',
    '```md',
    '[[ignored-in-fence]]',
    '```',
    'Embed: ![[Figure-1.1.png]]',
  ].join('\n');

  const out = preprocessObsidianMarkdown(input);
  assert.match(out, /\[Next\]\(wikilink:\/\/02-Special-Purpose-Diodes\)/);
  assert.match(out, /`\[\[literal\]\]`/);
  assert.match(out, /\[\[ignored-in-fence\]\]/);
  assert.match(out, /!\[Figure-1\.1\.png\]\(\.\/assets\/Figure-1\.1\.png\)/);
});

test('Express 5 server boots in production mode and enforces route safety', async () => {
  process.env.RUAN_NO_LISTEN = '1';
  process.env.RUAN_DISABLE_DISK_CACHE = '1';
  process.env.NODE_ENV = 'production';

  const { createApp, validateSafeVaultPath } = await import('../server.js');
  assert.equal(validateSafeVaultPath('../etc/passwd'), null);
  assert.equal(validateSafeVaultPath('/Analog Electronics/INDEX.md'), 'Analog Electronics/INDEX.md');

  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const healthResp = await fetch(`${base}/health`);
    assert.equal(healthResp.status, 200);
    const health = (await healthResp.json()) as { status: string };
    assert.equal(health.status, 'ok');

    const traversalResp = await fetch(`${base}/api/note?path=${encodeURIComponent('../../package.json')}`);
    assert.equal(traversalResp.status, 404);

    const badAssetResp = await fetch(`${base}/api/asset?path=${encodeURIComponent('server.ts')}`);
    assert.equal(badAssetResp.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('compileMarkdownToSections chunks H2 sections, extracts Mermaid and figures, renders KaTeX, and strips raw HTML', () => {
  const md = [
    '# 1. Diode Fundamentals',
    '',
    'See [[02-Special-Purpose-Diodes|Next]] and $V_T = kT/q$.',
    '',
    '<script>alert("xss")</script>',
    '',
    '```mermaid',
    'mindmap',
    '  root((Diode))',
    '```',
    '',
    '## 1.1 I-V Curve',
    '',
    '![Figure 1.1](./assets/Figure-1.1.png)',
    '',
    '$$',
    'I_D = I_S (e^{V_D/V_T} - 1)',
    '$$',
  ].join('\n');

  const sections = compileMarkdownToSections(
    md,
    'Analog Electronics/01-Diode-Fundamentals-for-Circuit-Analysis.md'
  );
  assert.equal(sections.length, 2);
  assert.equal(sections[0].blocks[0].kind, 'html');
  assert.match(sections[0].blocks[0].html, /data-wikilink="02-Special-Purpose-Diodes"/);
  assert.match(sections[0].blocks[0].html, /class="katex"/);
  assert.doesNotMatch(sections[0].blocks[0].html, /<script>/);
  assert.equal(sections[0].blocks[1].kind, 'mermaid');
  assert.equal(sections[1].blocks[0].kind, 'html');
  assert.match(sections[1].blocks[0].html, /id="11-i-v-curve"/);
  assert.equal(sections[1].blocks[1].kind, 'figure');
  assert.equal(sections[1].blocks[1].src, 'Analog Electronics/assets/Figure-1.1.png');
  assert.equal(sections[1].blocks[2].kind, 'html');
  assert.match(sections[1].blocks[2].html, /katex-display/);
});

test('compileMarkdownToSections upgrades single-line display math, table math pipes, callouts, and figure captions', () => {
  const md = [
    '$$V_T = \\frac{kT}{q}$$',
    '',
    '> [!important] Key Fact',
    '> Thermal voltage is $V_T \\approx 26\\text{ mV}$.',
    '> $$I_D = I_S e^{V_D / (n V_T)}$$',
    '',
    '> *Figure 1.1: Forward and reverse characteristics.*',
    '',
    '| Scheme | Condition |',
    '|---|---|',
    '| AM | $|k_a m(t)| \\le 1$ |',
  ].join('\n');

  const sections = compileMarkdownToSections(md, 'Communications/01-AM.md');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].blocks[0].kind, 'html');
  const html = sections[0].blocks[0].html;

  // Both single-line and blockquote $$...$$ become true display math with Copy TeX
  assert.equal((html.match(/class="katex-display"/g) || []).length, 2);
  assert.equal((html.match(/class="ruan-math-block"/g) || []).length, 2);
  assert.match(html, /data-copy-text="V_T = \\frac\{kT\}\{q\}"/);

  // Callout & figure caption
  assert.match(html, /class="ruan-callout ruan-callout-important"/);
  assert.match(html, /class="ruan-callout-title">Key Fact<\/div>/);
  assert.match(html, /class="ruan-figure-caption"/);

  // Table math with |x| stays in 2 columns without leaking raw $
  const stripped = html.replace(/<annotation[\s\S]*?<\/annotation>/g, '');
  assert.doesNotMatch(stripped, /\$/);
  assert.equal((html.match(/<td>/g) || []).length, 2);
});

test('compileMarkdownToSections handles Obsidian multi-line aligned/array math, escaped dollars, and blocks unsafe URLs', () => {
  const md = [
    '$$\\begin{aligned}',
    '\\nabla \\cdot \\mathbf{D} &= \\rho_v \\\\',
    '\\nabla \\cdot \\mathbf{B} &= 0',
    '\\end{aligned}$$',
    '',
    '$$\\begin{array}{c\\|cc}',
    's^2 & 1 & 2 \\\\',
    's^1 & 3 & 4',
    '\\end{array}$$',
    '',
    'Cost range: ($\\$1\\text{M}\\text{--}\\$50\\text{M}+$)',
    '',
    '[bad-js](javascript:alert(1)) [bad-data](data:text/html,<script>alert(1)</script>) [broken](wikilink://%E0%A4%A)',
    '',
    '![bad-svg](data:image/svg+xml,%3Csvg%20onload=alert(1)%3E)',
  ].join('\n');

  const sections = compileMarkdownToSections(md, 'Electromagnetics/09-Maxwells-Equations.md');
  const html = sections
    .flatMap((s) => s.blocks.filter((b) => b.kind === 'html').map((b) => b.html))
    .join('\n');

  assert.equal((html.match(/class="katex-display"/g) || []).length, 2);
  assert.doesNotMatch(html, /katex-error/);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.doesNotMatch(html, /href="data:text\/html/i);
  const figs = sections.flatMap((s) => s.blocks.filter((b) => b.kind === 'figure'));
  assert.equal(figs.length, 1);
  assert.equal(figs[0].src, '');
});

test('extractNoteHeadings matches compiled DOM heading IDs for math and duplicate headings', () => {
  const md = [
    '# Overview',
    '',
    '## Standard Values of Thermal Voltage $V_T$',
    'Text',
    '### Circuit Operation',
    'Part 1',
    '### Circuit Operation',
    'Part 2',
    '## $E = mc^2$',
    'Pure math heading',
  ].join('\n');

  const headings = extractNoteHeadings(md);
  const sections = compileMarkdownToSections(md, 'Analog Electronics/03-Rectifiers.md');
  const html = sections
    .flatMap((s) => s.blocks.filter((b) => b.kind === 'html').map((b) => b.html))
    .join('\n');
  const domIds = [...html.matchAll(/<h[1-6][^>]*\sid="([^"]+)"/g)].map((m) => m[1]);

  assert.deepEqual(
    headings.map((h) => h.slug),
    domIds
  );
  assert.deepEqual(domIds, [
    'overview',
    'standard-values-of-thermal-voltage',
    'circuit-operation',
    'circuit-operation-2',
    'section',
  ]);

  assert.equal(
    formatHeadingDisplayText('Role of the Ideality Factor $\\eta$ and $V_\\gamma$'),
    'Role of the Ideality Factor η and V_γ'
  );
  assert.equal(
    formatHeadingDisplayText('Standard Values of Thermal Voltage $V_T$'),
    'Standard Values of Thermal Voltage V_T'
  );
});

test('buildManifestFromTree and parseNoteDocument safely organize notes, assets, and frontmatter for static Pages mode', () => {
  const manifest = buildManifestFromTree(
    [
      { path: '.obsidian/app.json', mode: '100644', type: 'blob', sha: 'ignore1' },
      { path: 'README.md', mode: '100644', type: 'blob', sha: 'sha-readme', size: 120 },
      { path: 'Analog Electronics/INDEX.md', mode: '100644', type: 'blob', sha: 'sha-idx', size: 80 },
      { path: 'Analog Electronics/CHEATSHEET.md', mode: '100644', type: 'blob', sha: 'sha-cs', size: 90 },
      { path: 'Analog Electronics/10-OpAmp.md', mode: '100644', type: 'blob', sha: 'sha-10', size: 500 },
      { path: 'Analog Electronics/02-Diodes.md', mode: '100644', type: 'blob', sha: 'sha-02', size: 400 },
      { path: 'Analog Electronics/assets/Figure-1.png', mode: '100644', type: 'blob', sha: 'sha-fig', size: 2048 },
    ],
    'Ruan-Annotations'
  );

  assert.equal(manifest.subject_count, 1);
  assert.equal(manifest.total_chapters, 2);
  assert.equal(manifest.total_assets, 1);
  assert.equal(manifest.subjects[0].chapters[0].name, '02-Diodes.md');
  assert.equal(manifest.subjects[0].chapters[1].name, '10-OpAmp.md');

  const rawMd = [
    '---',
    'subject: "Analog Electronics"',
    'topic: 2',
    '__proto__: polluted',
    'tags:',
    '  - ec',
    '  - diodes',
    '---',
    '',
    '# Diode Circuits',
    '',
    '## 2.1 Load Line',
    'Current and voltage.',
  ].join('\n');

  const doc = parseNoteDocument('Analog Electronics/02-Diodes.md', rawMd, 'sha-02');
  assert.equal(doc.subject, 'Analog Electronics');
  assert.equal(doc.frontmatter.subject, 'Analog Electronics');
  assert.equal(doc.frontmatter.topic, 2);
  assert.deepEqual(doc.frontmatter.tags, ['ec', 'diodes']);
  assert.equal(Object.prototype.hasOwnProperty.call(doc.frontmatter, '__proto__'), false);
  assert.equal(doc.headings.length, 2);
  assert.equal(doc.headings[1].slug, '21-load-line');
});

test('searchVaultRecords supports multi-word concept queries, typo tolerance, and snippet ranking', () => {
  const entries = [
    {
      path: 'Analog Electronics/01-Diode-Fundamentals.md',
      name: '01-Diode-Fundamentals.md',
      size: 1000,
    },
    {
      path: 'Analog Electronics/04-MOSFET-Basics.md',
      name: '04-MOSFET-Basics.md',
      size: 1000,
    },
    {
      path: 'Control Systems/05-Frequency-Response.md',
      name: '05-Frequency-Response.md',
      size: 1000,
    },
  ];

  const records: Record<string, SearchableNoteRecord> = {
    'Analog Electronics/01-Diode-Fundamentals.md': {
      subject: 'Analog Electronics',
      headings: [
        { text: '1.1 Shockley Diode Equation', slug: '11-shockley-diode-equation' },
        { text: '1.2 Forward Resistance', slug: '12-forward-resistance' },
      ],
      body: 'The Shockley equation relates diode current to thermal voltage and forward dynamic resistance.',
    },
    'Analog Electronics/04-MOSFET-Basics.md': {
      subject: 'Analog Electronics',
      headings: [{ text: '4.1 Threshold Voltage and Saturation', slug: '41-threshold-voltage-and-saturation' }],
      body: 'In a MOSFET amplifier, channel length modulation sets output resistance.',
    },
    'Control Systems/05-Frequency-Response.md': {
      subject: 'Control Systems',
      headings: [{ text: '5.2 Nyquist Stability Criterion', slug: '52-nyquist-stability-criterion' }],
      body: 'Nyquist plots encircle the minus one point to determine closed-loop stability.',
    },
  };

  assert.deepEqual(tokenizeSearchQuery('  Shockley, diode!! + resistance  '), [
    'shockley',
    'diode',
    'resistance',
  ]);

  // Multi-word query ranks the note covering all tokens first
  const multiHits = searchVaultRecords({
    entries,
    getRecord: (p) => records[p],
    query: 'diode forward resistance',
  });
  assert.equal(multiHits.length >= 1, true);
  assert.equal(multiHits[0].path, 'Analog Electronics/01-Diode-Fundamentals.md');

  // Typo-tolerant queries match despite minor misspellings
  const shocklyHits = searchVaultRecords({
    entries,
    getRecord: (p) => records[p],
    query: 'shockly diode',
  });
  assert.equal(shocklyHits[0]?.path, 'Analog Electronics/01-Diode-Fundamentals.md');
  assert.equal(shocklyHits[0]?.headingSlug, '11-shockley-diode-equation');

  const mosfetHits = searchVaultRecords({
    entries,
    getRecord: (p) => records[p],
    query: 'mosffet',
  });
  assert.equal(mosfetHits[0]?.path, 'Analog Electronics/04-MOSFET-Basics.md');

  const nyquistHits = searchVaultRecords({
    entries,
    getRecord: (p) => records[p],
    query: 'nyqist',
  });
  assert.equal(nyquistHits[0]?.path, 'Control Systems/05-Frequency-Response.md');

  // Unrelated gibberish should return empty
  const none = searchVaultRecords({
    entries,
    getRecord: (p) => records[p],
    query: 'zzzzqwerty xyzabc',
  });
  assert.equal(none.length, 0);
});

test('splitHighlightSegments splits case-insensitively without corrupting surrounding text', () => {
  const segments = splitHighlightSegments('The Shockley diode equation uses V_T.', [
    'diode',
    'shockley',
    'Shockley',
    'a',
  ]);
  assert.deepEqual(segments, [
    { text: 'The ', highlighted: false },
    { text: 'Shockley', highlighted: true },
    { text: ' ', highlighted: false },
    { text: 'diode', highlighted: true },
    { text: ' equation uses V_T.', highlighted: false },
  ]);
});




