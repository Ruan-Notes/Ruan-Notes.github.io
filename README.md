# ruan

**Ruan Annotations Reader** — Cross-platform offline-first study app (**Linux Native** & **Android APK**) built with **Rust (Tauri v2)** + **React/Vite**, designed for [Ruan-Annotations](https://github.com/priyankparan/Ruan-Annotations).

**Status:** `SCAFFOLDED` (Architecture, specification, and vault manifest generator ready; UI & Tauri app pending implementation)

---

## Core Functions & Capabilities
1. **Obsidian Vault Rendering**
   - Chapter & subject navigation via `INDEX.md` and `TRACKER.md`
   - Full `[[WikiLinks]]` and heading anchor (`[[Note#Heading|Label]]`) resolution
   - LaTeX math rendering (`$...$` inline, `$$...$$` display via KaTeX)
   - Mermaid mind maps and diagrams
   - Local & bundled `./assets/*.png` figure rendering
2. **Offline-First Smart Sync**
   - **Linux:** Reads local [My-Notes](file:///home/velnyr/Projects/My-Notes) directly or syncs via `git pull`
   - **Android:** Compares local `manifest.json` SHA-256 hashes against `Ruan-Annotations` on GitHub and downloads only modified `.md` / `.png` files — no APK rebuild needed for note updates
3. **Study & Navigation Tools**
   - Fast full-text search across all `169+` notes
   - Dedicated `CHEATSHEET.md` quick-review mode for exam revision
   - Bookmarks, reading progress tracking, and dark/light themes

## Repository Structure
- `frontend/` — React/TypeScript UI (prototyped in Google AI Studio)
- `src-tauri/` — Rust backend (Tauri v2 desktop + Android target)
- `scripts/` — [generate_manifest.py](./scripts/generate_manifest.py) to index `Ruan-Annotations` into `manifest.json`
- `docs/` — [SPECIFICATION.md](./docs/SPECIFICATION.md) & architecture notes

## Usage (Manifest Generator)
```bash
make manifest   # Index local Ruan-Annotations (/home/velnyr/Projects/My-Notes) -> build/manifest.json
make clean      # Remove build/ artifacts
```
