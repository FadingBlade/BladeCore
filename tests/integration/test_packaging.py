import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "fixtures"))

import builders  # noqa: E402
import common  # noqa: E402

TOOLS = builders.ROOT / "tools"


def run(*args, cwd=None):
    return subprocess.run([sys.executable, *map(str, args)], capture_output=True, text=True, cwd=cwd)


class PackagingTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)

    def build(self, name="proj", out="out", **kwargs):
        project = builders.make_project(self.tmp / name, **kwargs)
        result = run(TOOLS / "package.py", "--project", project, "--output", self.tmp / out)
        return project, self.tmp / out, result

    def test_package_creates_zip_checksum_and_report(self):
        _, out, result = self.build(extra_files={"tests/t.js": "x", "README.md": "dev", ".env": "A=1"})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        zip_path = out / "Fixture-1.0.0.zip"
        self.assertTrue(zip_path.is_file())

        with zipfile.ZipFile(zip_path) as zf:
            self.assertIsNone(zf.testzip())
            names = zf.namelist()
            self.assertEqual(names, sorted(names))
            self.assertIn("manifest.json", names)
            self.assertIn("vendor/bladecore/core/index.js", names)
            self.assertIn("vendor/bladecore/version.js", names)
            for forbidden in ("tests/t.js", "README.md", ".env", "bladecore.json"):
                self.assertNotIn(forbidden, names)
            self.assertTrue(all(i.date_time == (1980, 1, 1, 0, 0, 0) for i in zf.infolist()))

        digest = common.sha256_file(zip_path)
        self.assertEqual((out / "Fixture-1.0.0.zip.sha256").read_text(), f"{digest}  Fixture-1.0.0.zip\n")
        self.assertIn(digest, result.stdout)

        report = json.loads((out / "Fixture-1.0.0.build-report.json").read_text())
        self.assertEqual(report["productVersion"], "1.0.0")
        self.assertEqual(report["bladeCoreVersion"], builders.GOOD_CONFIG["bladeCoreVersion"])
        self.assertEqual(report["zip"]["sha256"], digest)
        self.assertEqual(sorted(f["path"] for f in report["files"]), names)
        self.assertTrue(report["validation"]["ok"] and report["zipValidation"]["ok"])
        # Reproducibility: no machine-specific paths in the report.
        text = json.dumps(report)
        self.assertNotIn(str(self.tmp), text)
        self.assertNotIn("/tmp", text)

    def test_unpacked_output_matches_zip(self):
        _, out, _ = self.build()
        unpacked = out / "Fixture-1.0.0"
        with zipfile.ZipFile(out / "Fixture-1.0.0.zip") as zf:
            self.assertEqual(sorted(zf.namelist()), common.list_tree(unpacked))

    def test_packaging_is_reproducible(self):
        _, out1, r1 = self.build(out="o1")
        _, out2, r2 = self.build(name="proj", out="o2")
        self.assertEqual(r1.returncode, 0)
        self.assertEqual(r2.returncode, 0)
        self.assertEqual((out1 / "Fixture-1.0.0.zip").read_bytes(), (out2 / "Fixture-1.0.0.zip").read_bytes())
        self.assertEqual((out1 / "Fixture-1.0.0.build-report.json").read_text(), (out2 / "Fixture-1.0.0.build-report.json").read_text())

    def test_validation_failure_writes_nothing_and_fails(self):
        _, out, result = self.build(extra_files={"bad.js": "eval('x')"})
        self.assertEqual(result.returncode, 1)
        self.assertIn("eval()", result.stdout)
        self.assertIn("nothing was written", result.stdout)
        self.assertFalse(out.exists())

    def test_missing_asset_and_remote_script_block_packaging(self):
        _, out, result = self.build(manifest={"action": {"default_popup": "gone.html"}})
        self.assertEqual(result.returncode, 1)
        self.assertFalse(out.exists())
        _, out2, result2 = self.build(name="p2", out="o2", extra_files={"p.html": '<script src="https://cdn.example/x.js"></script>'})
        self.assertEqual(result2.returncode, 1)
        self.assertFalse(out2.exists())

    def test_wrong_bladecore_pin_fails(self):
        _, out, result = self.build(config={"bladeCoreVersion": "0.0.1"})
        self.assertEqual(result.returncode, 1)
        self.assertFalse(out.exists())

    def test_sync_vendor_for_unpacked_development(self):
        project = builders.make_project(self.tmp / "dev")
        result = run(TOOLS / "package.py", "--project", project, "--output", self.tmp / "o", "--sync-vendor")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertTrue((project / "vendor/bladecore/core/index.js").is_file())
        # Project with synced vendor still packages to the identical archive.
        again = run(TOOLS / "package.py", "--project", project, "--output", self.tmp / "o2")
        self.assertEqual(again.returncode, 0)
        self.assertEqual((self.tmp / "o/Fixture-1.0.0.zip").read_bytes(), (self.tmp / "o2/Fixture-1.0.0.zip").read_bytes())

    def test_non_directory_project_is_usage_error(self):
        self.assertEqual(run(TOOLS / "package.py", "--project", self.tmp / "nope", "--output", self.tmp / "o").returncode, 2)

    def test_tampered_staging_detected_by_dir_validation(self):
        _, out, _ = self.build()
        (out / "Fixture-1.0.0" / "evil.js").write_text("eval('x')")
        result = run(TOOLS / "validate.py", "--dir", out / "Fixture-1.0.0")
        self.assertEqual(result.returncode, 1)


if __name__ == "__main__":
    unittest.main()
