#!/usr/bin/env python3
"""Summarize a Manifest V3 file: identity, entry points, permissions and risks.

Usage:
  python tools/inspect_manifest.py demo/BladeTest/manifest.json [--json]

Exit codes: 0 = readable manifest with no errors, 1 = problems found, 2 = file unreadable.
Only the JSON is inspected; referenced files are not checked here (use validate.py).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import common


def options_page(data: dict):
    ui = data.get("options_ui")
    if isinstance(ui, dict) and isinstance(ui.get("page"), str):
        return ui["page"]
    page = data.get("options_page")
    return page if isinstance(page, str) else None


def inspect(manifest_path: Path):
    report = common.Report()
    data = common.read_json(manifest_path, report)
    if data is None:
        return None, report
    # Reuse the full manifest checks, minus file existence (the directory may be partial).
    root = manifest_path.parent
    check = common.Report()
    common.validate_manifest(root, check)
    report.errors += [e for e in check.errors if "references missing file" not in e]
    report.warnings += check.warnings

    perms = [p for p in data.get("permissions", []) if isinstance(p, str)]
    summary = {
        "name": data.get("name"),
        "version": data.get("version"),
        "manifest_version": data.get("manifest_version"),
        "service_worker": (data.get("background") or {}).get("service_worker") if isinstance(data.get("background"), dict) else None,
        "popup": (data.get("action") or {}).get("default_popup") if isinstance(data.get("action"), dict) else None,
        "options_page": options_page(data),
        "permissions": sorted(perms),
        "sensitive_permissions": sorted(p for p in perms if p in common.SENSITIVE_PERMISSIONS),
        "optional_permissions": sorted(p for p in data.get("optional_permissions", []) if isinstance(p, str)),
        "host_permissions": sorted(h for h in data.get("host_permissions", []) if isinstance(h, str)),
        "optional_host_permissions": sorted(h for h in data.get("optional_host_permissions", []) if isinstance(h, str)),
        "content_scripts": len(data.get("content_scripts") or []),
        "content_security_policy": data.get("content_security_policy"),
    }
    return summary, report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    summary, report = inspect(args.manifest)
    if summary is None:
        for e in report.errors:
            print(f"ERROR   {e}")
        return 2
    if args.json:
        print(json.dumps({"summary": summary, "report": report.to_dict()}, indent=2, sort_keys=True))
    else:
        for key, value in summary.items():
            print(f"{key:26} {value if value not in ([], None) else '-'}")
        for e in sorted(report.errors):
            print(f"ERROR   {e}")
        for w in sorted(report.warnings):
            print(f"WARNING {w}")
        print("OK" if report.ok else "PROBLEMS FOUND")
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
