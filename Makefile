.PHONY: help check-tools manifest clean

VAULT_DIR ?= /home/velnyr/Projects/My-Notes

help:
	@echo "Targets: check-tools manifest clean"

check-tools:
	@command -v python3 >/dev/null && python3 --version || echo "MISSING: python3"
	@command -v node >/dev/null && node --version || echo "MISSING: node"
	@command -v rustc >/dev/null && rustc --version || echo "MISSING (required for Tauri build): rustc"
	@command -v cargo >/dev/null && cargo --version || echo "MISSING (required for Tauri build): cargo"

manifest:
	python3 scripts/generate_manifest.py --vault "$(VAULT_DIR)" --out build/manifest.json

clean:
	rm -rf build
