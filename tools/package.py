#!/usr/bin/env python3
"""Package a BladeCore-based extension into a release ZIP. No Node.js or npm needed.

Usage:
  python tools/package.py --project demo/BladeTest
  python tools/package.py --project demo/BladeTest --output dist
  python tools/package.py --project demo/BladeTest --sync-vendor   # also copy BladeCore into the
                                                                    # project's vendor/ for "Load unpacked"

Outputs in the output directory (default: <repo>/dist):
  <Product>-<version>/            staged, unpacked extension (load this with "Load unpacked")
  <Product>-<version>.zip         release package (deterministic file list, order, timestamps)
  <Product>-<version>.zip.sha256  checksum in `sha256sum` format
  <Product>-<version>.build-report.json

Steps: read bladecore.json -> check the pinned BladeCore version -> stage product files and
only the required BladeCore modules -> validate the staged tree -> create ZIP -> verify the ZIP
(integrity, file list, and a full re-validation of its extracted contents) -> checksum -> report.
Nothing is written to the output directory unless validation passes.

Exit codes: 0 = success, 1 = validation/packaging failure, 2 = usage/config error.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

import common
from validate import print_report


def safe_name(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", text).strip("-") or "extension"


def package(project: Path, output: Path, sync_vendor: bool = False, core_root: Path = common.REPO_ROOT) -> int:
    report = common.Report()
    if not project.is_dir():
        print(f"ERROR   {project}: not a directory")
        return 2
    manifest = common.read_json(project / "manifest.json", report)
    cfg = common.validate_bladecore_config(project, manifest, report)
    if cfg is None or manifest is None or not report.ok:
        print_report(report, str(project))
        return 1

    base = f"{safe_name(cfg['product'])}-{manifest.get('version')}"
    with tempfile.TemporaryDirectory(prefix="bladecore-package-") as tmp:
        work = Path(tmp)
        stage = work / base
        try:
            info = common.stage_project(project, stage, core_root)
        except ValueError as exc:
            print(f"ERROR   {exc}")
            return 1

        common.validate_tree(stage, report, cfg)
        if not report.ok:
            print_report(report, f"{project} (staged)")
            print("Packaging aborted: nothing was written.")
            return 1

        zip_path = work / f"{base}.zip"
        names = common.create_zip(stage, zip_path)

        # Verify the ZIP itself, not just the staging directory.
        verify = common.Report()
        with zipfile.ZipFile(zip_path) as zf:
            bad = zf.testzip()
            if bad:
                print(f"ERROR   ZIP integrity check failed at {bad}")
                return 1
            if sorted(zf.namelist()) != names:
                print("ERROR   ZIP file list differs from the staged file list")
                return 1
            extracted = work / "extracted"
            zf.extractall(extracted)
        common.validate_tree(extracted, verify, cfg)
        if not verify.ok:
            print_report(verify, "extracted ZIP")
            return 1

        digest = common.sha256_file(zip_path)
        files = [{"path": n, "size": (stage / n).stat().st_size, "sha256": common.sha256_file(stage / n)} for n in names]
        build_report = {
            "product": cfg["product"],
            "productVersion": manifest["version"],
            "bladeCoreVersion": info["bladeCoreVersion"],
            "bladeCoreModules": info["modules"],
            "manifestVersion": manifest["manifest_version"],
            "zip": {"name": f"{base}.zip", "sha256": digest, "fileCount": len(names)},
            "validation": report.to_dict(),
            "zipValidation": verify.to_dict(),
            "files": files,
            "reproducibility": "Sorted paths, fixed ZIP timestamps and permissions, no absolute paths or build times. "
                               "Remaining nondeterminism: DEFLATE output bytes may differ between zlib versions.",
        }

        output.mkdir(parents=True, exist_ok=True)
        out_stage = output / base
        if out_stage.exists():
            shutil.rmtree(out_stage)
        shutil.copytree(stage, out_stage)
        shutil.copyfile(zip_path, output / f"{base}.zip")
        (output / f"{base}.zip.sha256").write_text(f"{digest}  {base}.zip\n", encoding="utf-8")
        (output / f"{base}.build-report.json").write_text(json.dumps(build_report, indent=2, sort_keys=True) + "\n", encoding="utf-8")

        if sync_vendor:
            target = project / common.VENDOR_REL
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(stage / common.VENDOR_REL, target)

    print_report(report, str(project))
    print(f"ZIP:      {output / (base + '.zip')}")
    print(f"SHA-256:  {digest}")
    print(f"Files:    {len(names)}  (BladeCore {info['bladeCoreVersion']}, modules: {', '.join(info['modules'])})")
    print(f"Unpacked: {out_stage}  (load this folder with 'Load unpacked')")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=common.REPO_ROOT / "dist")
    parser.add_argument("--sync-vendor", action="store_true", help="copy the bundled BladeCore modules into <project>/vendor/bladecore for unpacked development")
    args = parser.parse_args(argv)
    return package(args.project, args.output, args.sync_vendor)


if __name__ == "__main__":
    sys.exit(main())
