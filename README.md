# Ruan Notes (`Ruan-Notes.github.io`)

Web reader and offline-capable study interface for the [Ruan-Annotations](https://github.com/priyankparan/Ruan-Annotations) ECE study vault — built with React, TypeScript, Vite, Tailwind CSS, Express, KaTeX, and Mermaid.

## Features
- Subject and chapter navigation via `INDEX.md` and `CHEATSHEET.md`
- `[[WikiLinks]]` and `#Heading` anchor resolution
- LaTeX math rendering (KaTeX) and Mermaid diagrams
- Full-text search modal and offline caching

## Local Development
```bash
npm install
npm run dev     # Start dev server (tsx server.ts)
npm run build   # Build production bundle (vite build)
npm run lint    # Typecheck (tsc --noEmit)
npm test        # Run vault tests (tsx --test tests/*.test.ts)
```
