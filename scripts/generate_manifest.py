#!/usr/bin/env python3
"""Generate a manifest.json index for the Ruan-Annotations Obsidian vault."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

IGNORE_DIRS = {".git", ".obsidian", ".trash"}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def file_entry(path: Path, vault_root: Path) -> dict:
    return {
        "path": path.relative_to(vault_root).as_posix(),
        "name": path.name,
        "size_bytes": path.stat().st_size,
        "sha256": sha256_file(path),
    }


def build_manifest(vault_root: Path) -> dict:
    subjects = []
    for sub in sorted(p for p in vault_root.iterdir() if p.is_dir() and p.name not in IGNORE_DIRS):
        md_files = sorted(sub.glob("*.md"))
        chapters = [file_entry(f, vault_root) for f in md_files if f.name[0].isdigit()]
        other_notes = [
            file_entry(f, vault_root)
            for f in md_files
            if not f.name[0].isdigit() and f.name not in {"INDEX.md", "CHEATSHEET.md"}
        ]
        assets_dir = sub / "assets"
        assets = (
            [file_entry(a, vault_root) for a in sorted(assets_dir.iterdir()) if a.is_file()]
            if assets_dir.is_dir()
            else []
        )

        subjects.append({
            "name": sub.name,
            "index": file_entry(sub / "INDEX.md", vault_root) if (sub / "INDEX.md").is_file() else None,
            "cheatsheet": file_entry(sub / "CHEATSHEET.md", vault_root) if (sub / "CHEATSHEET.md").is_file() else None,
            "chapters": chapters,
            "other_notes": other_notes,
            "assets": assets,
        })

    root_docs = [
        file_entry(f, vault_root)
        for f in sorted(vault_root.glob("*.md"))
        if f.is_file()
    ]

    return {
        "vault_name": "Ruan-Annotations",
        "subject_count": len(subjects),
        "total_chapters": sum(len(s["chapters"]) for s in subjects),
        "total_assets": sum(len(s["assets"]) for s in subjects),
        "root_docs": root_docs,
        "subjects": subjects,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--vault",
        type=Path,
        default=Path("/home/velnyr/Projects/My-Notes"),
        help="Path to local Ruan-Annotations vault",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("build/manifest.json"),
        help="Output manifest JSON path",
    )
    args = parser.parse_args()

    if not args.vault.is_dir():
        raise SystemExit(f"Vault directory not found: {args.vault}")

    manifest = build_manifest(args.vault.resolve())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(manifest, indent=2) + "\n")
    print(
        f"Generated {args.out}: {manifest['subject_count']} subjects, "
        f"{manifest['total_chapters']} chapters, {manifest['total_assets']} assets"
    )


if __name__ == "__main__":
    main()
