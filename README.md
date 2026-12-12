# Ruan Annotations

A security-hardened web platform for reading engineering study notes from [Ruan-Annotations](https://github.com/priyankparan/Ruan-Annotations) with KaTeX math typesetting, Mermaid diagrams, formula cheat sheets, and four reading themes (Pure Black AMOLED default, Charcoal Dark, Warm Read, and White).

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Deploying to GitHub Pages (`*.github.io`)

1. Push this repository to GitHub (`Ruan-Notes/Ruan-Notes.github.io`).
2. In GitHub **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The included `.github/workflows/deploy-pages.yml` workflow automatically runs tests, pre-builds the vault manifest and full-text search index from `Ruan-Annotations`, compiles the static site (`npm run build:pages`), and deploys it to GitHub Pages on every push and daily at `04:00 UTC`.

To build the static GitHub Pages bundle locally:

```bash
npx tsx scripts/generate-static-vault.ts
npm run build:pages
```

## Build & Verification

```bash
npm run test
npm run lint
npm run build
```

## Security Architecture

- **Zero-Trust Content Sanitization**: Markdown HAST element/attribute allowlist, KaTeX `trust: false` + expansion caps, Mermaid `securityLevel: 'strict'`, and SVG sanitization.
- **Asset Verification**: Manifest-pinned asset allowlist, file magic-byte verification (`.png`, `.jpg`, `.webp`, `.svg`), and `no-referrer` policy in both Express proxy mode and static GitHub Pages mode.
- **Zero Tracking**: No accounts, analytics scripts, or tracking cookies; theme and reading progress stay in browser storage.
