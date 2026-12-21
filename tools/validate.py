#!/usr/bin/env python3
"""Validate a BladeCore-based extension project.

Usage:
  python tools/validate.py --project demo/BladeTest     # stage in a temp dir, then validate
  python tools/validate.py --dir path/to/unpacked       # validate a directory as-is

Exit codes: 0 = all checks passed, 1 = validation errors, 2 = usage/config error.
Warnings never change the exit code but are always printed.
The tool reads and copies files only; it never executes extension code.
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

import common


def print_report(report: common.Report, label: str, as_json: bool = False) -> None:
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
        return
    for msg in sorted(report.errors):
        print(f"ERROR   {msg}")
    for msg in sorted(report.warnings):
        print(f"WARNING {msg}")
    status = "PASSED" if report.ok else "FAILED"
    print(f"{status}: {label} ({len(report.errors)} errors, {len(report.warnings)} warnings, {len(report.checks)} check groups run)")


def validate_project(project: Path, core_root: Path = common.REPO_ROOT) -> common.Report:
    report = common.Report()
    if not project.is_dir():
        report.error(f"{project}: not a directory")
        return report
    manifest = common.read_json(project / "manifest.json", report)
    cfg = common.validate_bladecore_config(project, manifest, report)
    if cfg is None or not report.ok:
        return report
    with tempfile.TemporaryDirectory(prefix="bladecore-validate-") as tmp:
        stage = Path(tmp) / "stage"
        try:
            common.stage_project(project, stage, core_root)
        except ValueError as exc:
            report.error(str(exc))
            return report
        common.validate_tree(stage, report, cfg)
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--project", type=Path, help="extension project directory (contains manifest.json and bladecore.json)")
    group.add_argument("--dir", type=Path, help="already-assembled extension directory to validate as-is")
    parser.add_argument("--json", action="store_true", help="print the report as JSON")
    args = parser.parse_args(argv)

    if args.project:
        report = validate_project(args.project)
        label = str(args.project)
    else:
        report = common.Report()
        if not args.dir.is_dir():
            report.error(f"{args.dir}: not a directory")
        else:
            common.validate_tree(args.dir, report)
        label = str(args.dir)
    print_report(report, label, args.json)
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
