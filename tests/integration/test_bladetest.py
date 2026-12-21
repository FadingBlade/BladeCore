"""Acceptance checks for the BladeTest demonstrator and the minimal example extension."""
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
import validate  # noqa: E402

ROOT = builders.ROOT
BLADETEST = ROOT / "demo" / "BladeTest"
EXAMPLE = ROOT / "examples" / "minimal-extension"


class BladeTestProject(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((BLADETEST / "manifest.json").read_text())
        cls.report = validate.validate_project(BLADETEST)

    def test_validates_without_errors(self):
        self.assertTrue(self.report.ok, self.report.errors)

    def test_only_expected_warning(self):
        # The single warning is the intentional optional https host permission.
        self.assertEqual(len(self.report.warnings), 1, self.report.warnings)
        self.assertIn("optional broad host permission", self.report.warnings[0])

    def test_minimum_install_time_permissions(self):
        m = self.manifest
        self.assertEqual(m["manifest_version"], 3)
        self.assertEqual(m["permissions"], ["storage"])
        self.assertNotIn("host_permissions", m)
        self.assertNotIn("content_scripts", m)
        self.assertEqual(m["optional_permissions"], ["notifications"])

    def test_csp_is_restrictive(self):
        self.assertEqual(self.manifest["content_security_policy"]["extension_pages"], "script-src 'self'; object-src 'self'")

    def test_no_hidden_network_or_remote_code_in_source(self):
        # Production source must not reference remote URLs except string examples in placeholders.
        for js in (BLADETEST / "src").rglob("*.js"):
            text = js.read_text()
            self.assertNotIn("eval(", text, js)
            self.assertNotIn("XMLHttpRequest", text, js)
            self.assertNotIn("sendBeacon", text, js)
            self.assertNotIn("WebSocket", text, js)
        for html in (BLADETEST / "src").glob("*.html"):
            self.assertNotIn("http://", html.read_text(), html)
            self.assertNotIn("https://", html.read_text(), html)

    def test_network_only_through_the_api_client_in_the_worker(self):
        hits = [p.relative_to(BLADETEST).as_posix() for p in (BLADETEST / "src").rglob("*.js") if "fetch(" in p.read_text()]
        self.assertEqual(hits, [], "BladeTest code must not call fetch() directly; use the BladeCore API client")

    def test_ships_required_features(self):
        src = {p.name for p in (BLADETEST / "src").rglob("*") if p.is_file()}
        for name in ("popup.js", "options.js", "background.js", "settings-tab.js", "events-tab.js", "network-tab.js", "account-tab.js", "diagnostics-tab.js", "components-tab.js"):
            self.assertIn(name, src)

    def test_api_test_defaults_to_disabled_and_mock_is_labelled(self):
        context = (BLADETEST / "src" / "context.js").read_text()
        self.assertIn("apiTestEnabled: false", context)
        account = (BLADETEST / "src" / "tabs" / "account-tab.js").read_text()
        self.assertIn("Mock provider", account)
        self.assertIn("does not contact Blade Account Card", account)


class BladeTestPackage(unittest.TestCase):
    def test_package_contents_and_checksum(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "dist"
            result = subprocess.run([sys.executable, str(ROOT / "tools" / "package.py"), "--project", str(BLADETEST), "--output", str(out)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            zip_path = out / "BladeTest-1.0.0.zip"
            with zipfile.ZipFile(zip_path) as zf:
                self.assertIsNone(zf.testzip())
                names = zf.namelist()
            for required in ("manifest.json", "src/background.js", "src/popup.html", "src/options.html", "assets/icon-128.png", "vendor/bladecore/version.js", "vendor/bladecore/core/messaging.js"):
                self.assertIn(required, names)
            for name in names:
                self.assertFalse(name.startswith(("tests/", "docs/")), name)
                self.assertFalse(name.lower().endswith(".md"), name)
                self.assertNotEqual(name, "bladecore.json")
            self.assertEqual((out / "BladeTest-1.0.0.zip.sha256").read_text().split()[0], common.sha256_file(zip_path))
            report = json.loads((out / "BladeTest-1.0.0.build-report.json").read_text())
            self.assertEqual(report["bladeCoreVersion"], common.read_version())


class ExampleExtension(unittest.TestCase):
    def test_minimal_example_validates(self):
        report = validate.validate_project(EXAMPLE)
        self.assertTrue(report.ok, report.errors)
        self.assertEqual(report.warnings, [])

    def test_example_requests_only_storage(self):
        m = json.loads((EXAMPLE / "manifest.json").read_text())
        self.assertEqual(m["permissions"], ["storage"])
        self.assertNotIn("host_permissions", m)


if __name__ == "__main__":
    unittest.main()
