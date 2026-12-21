"""Helpers that build throwaway extension projects for tests."""
import copy
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

GOOD_MANIFEST = {
    "manifest_version": 3,
    "name": "Fixture Extension",
    "version": "1.0.0",
    "description": "Test fixture.",
    "action": {"default_popup": "popup.html"},
    "background": {"service_worker": "background.js", "type": "module"},
    "permissions": ["storage"],
}
GOOD_CONFIG = {"product": "Fixture", "bladeCoreVersion": (ROOT / "VERSION").read_text().strip(), "modules": ["core", "storage"]}
GOOD_FILES = {
    "popup.html": '<!doctype html><html><head><link rel="stylesheet" href="popup.css"></head>'
                  '<body><script type="module" src="popup.js"></script></body></html>',
    "popup.css": "body { margin: 0; }",
    "popup.js": 'import { createStorage } from "./vendor/bladecore/storage/index.js";\nexport { createStorage };\n',
    "background.js": 'import { createEventBus } from "./vendor/bladecore/core/index.js";\ncreateEventBus();\n',
}


def merge(base, patch):
    """Shallow-merge patch into a deep copy; a value of None deletes the key."""
    out = copy.deepcopy(base)
    for key, value in (patch or {}).items():
        if value is None:
            out.pop(key, None)
        else:
            out[key] = value
    return out


def make_project(directory, manifest=None, config=None, files=None, extra_files=None, drop=()):
    """Create a project under `directory` and return its Path."""
    directory = Path(directory)
    if directory.exists():
        shutil.rmtree(directory)  # start clean so dropped files are really absent
    directory.mkdir(parents=True)
    (directory / "manifest.json").write_text(json.dumps(merge(GOOD_MANIFEST, manifest), indent=2))
    (directory / "bladecore.json").write_text(json.dumps(merge(GOOD_CONFIG, config), indent=2))
    all_files = dict(GOOD_FILES if files is None else files)
    all_files.update(extra_files or {})
    for name in drop:
        all_files.pop(name, None)
    for rel, content in all_files.items():
        path = directory / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8") if isinstance(content, str) else path.write_bytes(content)
    return directory
