import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "fixtures"))

import builders  # noqa: E402
import common  # noqa: E402
import validate  # noqa: E402
import inspect_manifest  # noqa: E402

TOOLS = builders.ROOT / "tools"


class ProjectTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)

    def check(self, **kwargs):
        project = builders.make_project(self.tmp / "proj", **kwargs)
        return validate.validate_project(project)

    def assertError(self, report, fragment):
        self.assertFalse(report.ok, f"expected failure containing {fragment!r}; got ok with warnings {report.warnings}")
        self.assertTrue(any(fragment in e for e in report.errors), f"no error containing {fragment!r} in {report.errors}")


class ManifestTests(ProjectTestCase):
    def test_good_project_passes(self):
        report = self.check()
        self.assertTrue(report.ok, report.errors)
        self.assertEqual(report.warnings, [])

    def test_manifest_v2_rejected(self):
        self.assertError(self.check(manifest={"manifest_version": 2}), "manifest_version must be 3")

    def test_required_fields(self):
        for key in ("name", "version", "description"):
            self.assertError(self.check(manifest={key: None}), f'"{key}" is required')

    def test_bad_versions(self):
        for bad in ("1.0.0.0.0", "01.0", "1.a", "70000.0", "v1"):
            self.assertError(self.check(manifest={"version": bad}), "not a valid browser extension version")

    def test_background_scripts_and_update_url(self):
        self.assertError(self.check(manifest={"background": {"service_worker": "background.js", "scripts": ["a.js"]}}), "not allowed in Manifest V3")
        self.assertError(self.check(manifest={"update_url": "https://x.example/u.xml"}), "update_url")

    def test_broad_hosts_rejected(self):
        for host in ("<all_urls>", "*://*/*", "https://*/*"):
            self.assertError(self.check(manifest={"host_permissions": [host]}), "broad host permission")
        self.assertError(self.check(manifest={"content_scripts": [{"matches": ["<all_urls>"], "js": ["popup.js"]}]}), "matches broad pattern")

    def test_specific_and_optional_hosts_allowed(self):
        report = self.check(manifest={"host_permissions": ["https://api.example/*"], "optional_host_permissions": ["https://*/*"]})
        self.assertTrue(report.ok, report.errors)
        self.assertTrue(any("optional broad host" in w for w in report.warnings))

    def test_sensitive_permission_warns(self):
        report = self.check(manifest={"permissions": ["storage", "history"]})
        self.assertTrue(report.ok)
        self.assertTrue(any('sensitive permission "history"' in w for w in report.warnings))

    def test_csp_rules(self):
        for policy in ("script-src 'self' 'unsafe-eval'; object-src 'self'", "script-src 'self' https://cdn.example", "script-src 'self' 'unsafe-inline'"):
            self.assertError(self.check(manifest={"content_security_policy": {"extension_pages": policy}}), "extension_pages")
        self.assertError(self.check(manifest={"content_security_policy": "script-src 'self'"}), "must be an object")
        ok = self.check(manifest={"content_security_policy": {"extension_pages": "script-src 'self'; object-src 'self'"}})
        self.assertTrue(ok.ok, ok.errors)

    def test_missing_referenced_files(self):
        self.assertError(self.check(drop=["popup.html"]), 'references missing file "popup.html"')
        self.assertError(self.check(drop=["background.js"]), "background.service_worker references missing file")
        self.assertError(self.check(manifest={"icons": {"16": "icons/16.png"}}), "icons[16] references missing file")
        self.assertError(self.check(manifest={"options_ui": {"page": "options.html"}}), "options_ui.page")

    def test_remote_manifest_refs_rejected(self):
        self.assertError(self.check(manifest={"background": {"service_worker": "https://evil.example/sw.js"}}), "packaged local file")

    def test_reference_escaping_package_rejected(self):
        self.assertError(self.check(manifest={"options_page": "../outside.html"}), "escapes the package")


class CodeScanTests(ProjectTestCase):
    def js(self, body, name="extra.js"):
        return self.check(extra_files={name: body})

    def test_eval_and_function_constructor(self):
        self.assertError(self.js("eval('1+1');"), "eval()")
        self.assertError(self.js("const f = new Function('return 1');"), "new Function()")
        self.assertError(self.js("setTimeout('doIt()', 10);"), "implicit eval")
        self.assertError(self.js("Function('return 1')();"), "Function() constructor")

    def test_comments_and_member_names_are_not_flagged(self):
        report = self.js("// eval('x') and new Function('y') are forbidden\n/* eval(1) */\nobj.eval(1);\nconst s = 'safe';\n")
        self.assertTrue(report.ok, report.errors)

    def test_remote_imports_rejected(self):
        self.assertError(self.js('import "https://evil.example/x.js";'), "remote or non-local")
        self.assertError(self.js('import { a } from "https://evil.example/x.js";'), "remote or non-local")
        self.assertError(self.js('const m = await import("https://evil.example/x.js");'), "remote or non-local")
        self.assertError(self.js('importScripts("https://evil.example/x.js");'), "remote or non-local")
        self.assertError(self.js('import "//evil.example/x.js";'), "remote or non-local")
        self.assertError(self.js('import "data:text/javascript,alert(1)";'), "remote or non-local")

    def test_missing_relative_import_and_bare_import(self):
        self.assertError(self.js('import { a } from "./nope.js";'), "does not exist")
        self.assertError(self.js('import { a } from "../../etc/x.js";'), "escapes the extension package")
        self.assertError(self.js('import x from "lodash";'), "bare import")

    def test_valid_relative_imports_pass(self):
        self.assertTrue(self.check(extra_files={"lib/a.js": "export const a = 1;", "b.js": 'import { a } from "./lib/a.js"; export { a };'}).ok)

    def test_innerhtml_warns_not_errors(self):
        report = self.js("document.body.innerHTML = 'x';")
        self.assertTrue(report.ok)
        self.assertTrue(any("innerHTML" in w for w in report.warnings))

    def test_secrets_detected(self):
        self.assertError(self.js('const k = "-----BEGIN RSA PRIVATE KEY-----";'), "private key")
        self.assertError(self.js('const c = { client_secret: "abcdef123456" };'), "client secret")


class HtmlScanTests(ProjectTestCase):
    def html(self, body):
        return self.check(extra_files={"page.html": f"<!doctype html><html><body>{body}</body></html>"})

    def test_remote_script_style_frame_rejected(self):
        self.assertError(self.html('<script src="https://cdn.example/x.js"></script>'), "remote <script>")
        self.assertError(self.html('<script src="//cdn.example/x.js"></script>'), "remote <script>")
        self.assertError(self.html('<link rel="stylesheet" href="https://cdn.example/x.css">'), "remote <link>")
        self.assertError(self.html('<iframe src="https://x.example"></iframe>'), "remote <iframe>")

    def test_inline_script_and_handlers_rejected(self):
        self.assertError(self.html("<script>alert(1)</script>"), "inline <script>")
        self.assertError(self.html('<button onclick="go()">x</button>'), "inline event handler")
        self.assertError(self.html('<a href="javascript:void(0)">x</a>'), "javascript: URL")

    def test_json_data_block_allowed(self):
        self.assertTrue(self.html('<script type="application/json">{"a":1}</script>').ok)

    def test_missing_local_resources_rejected(self):
        self.assertError(self.html('<script src="missing.js"></script>'), "does not exist")
        self.assertError(self.html('<link rel="stylesheet" href="missing.css">'), "does not exist")

    def test_remote_image_warns_only(self):
        report = self.html('<img src="https://img.example/a.png" alt="">')
        self.assertTrue(report.ok)
        self.assertTrue(any("remote <img>" in w for w in report.warnings))

    def test_remote_css_import_rejected(self):
        self.assertError(self.check(extra_files={"x.css": '@import url("https://fonts.example/f.css");'}), "remote @import")


class ConfigAndStagingTests(ProjectTestCase):
    def test_version_pin_must_match_available_release(self):
        self.assertError(self.check(config={"bladeCoreVersion": "9.9.9"}), "pins BladeCore 9.9.9")

    def test_unknown_module_and_missing_config(self):
        self.assertError(self.check(config={"modules": ["nonexistent"]}), "unknown BladeCore module")
        project = builders.make_project(self.tmp / "p2")
        (project / "bladecore.json").unlink()
        self.assertError(validate.validate_project(project), "bladecore.json")

    def test_module_closure_adds_dependencies(self):
        closure = common.module_closure(["core"])
        self.assertIn("utilities", closure)
        self.assertNotIn("ui", closure)
        self.assertNotIn("auth", closure)
        self.assertEqual(closure, sorted(closure))

    def test_stage_excludes_dev_files_and_stale_vendor(self):
        project = builders.make_project(
            self.tmp / "proj",
            extra_files={
                "tests/unit.test.js": "x", "README.md": "dev notes", ".env": "SECRET=1", "private.pem": "k",
                "node_modules/x/index.js": "x", "vendor/bladecore/stale.js": "stale", "assets/ok.txt": "ok",
            },
        )
        stage = self.tmp / "stage"
        common.stage_project(project, stage)
        files = common.list_tree(stage)
        for bad in ("tests/unit.test.js", "README.md", ".env", "private.pem", "bladecore.json", "vendor/bladecore/stale.js"):
            self.assertNotIn(bad, files)
        for good in ("manifest.json", "assets/ok.txt", "vendor/bladecore/core/index.js", "vendor/bladecore/utilities/ids.js", "vendor/bladecore/version.js"):
            self.assertIn(good, files)
        self.assertFalse(any(f.startswith("vendor/bladecore/ui/") for f in files))

    def test_validate_tree_flags_dev_files_in_prebuilt_dir(self):
        d = self.tmp / "built"
        (d / "tests").mkdir(parents=True)
        (d / "tests" / "a.js").write_text("x")
        (d / ".env").write_text("A=1")
        (d / "manifest.json").write_text('{"manifest_version":3,"name":"n","version":"1","description":"d"}')
        report = common.Report()
        common.validate_tree(d, report)
        self.assertError(report, "development-only")
        self.assertError(report, "must not be included")


class CliTests(ProjectTestCase):
    def run_tool(self, *args):
        return subprocess.run([sys.executable, *map(str, args)], capture_output=True, text=True, cwd=self.tmp)

    def test_validate_exit_codes(self):
        good = builders.make_project(self.tmp / "good")
        bad = builders.make_project(self.tmp / "bad", extra_files={"x.js": "eval(1)"})
        self.assertEqual(self.run_tool(TOOLS / "validate.py", "--project", good).returncode, 0)
        result = self.run_tool(TOOLS / "validate.py", "--project", bad)
        self.assertEqual(result.returncode, 1)
        self.assertIn("eval()", result.stdout)
        self.assertEqual(self.run_tool(TOOLS / "validate.py", "--project", self.tmp / "missing").returncode, 1)
        self.assertEqual(self.run_tool(TOOLS / "validate.py").returncode, 2)

    def test_inspect_manifest(self):
        good = builders.make_project(self.tmp / "good")
        result = self.run_tool(TOOLS / "inspect_manifest.py", good / "manifest.json")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("popup.html", result.stdout)
        bad = builders.make_project(self.tmp / "bad", manifest={"host_permissions": ["<all_urls>"]})
        self.assertEqual(self.run_tool(TOOLS / "inspect_manifest.py", bad / "manifest.json").returncode, 1)
        self.assertEqual(self.run_tool(TOOLS / "inspect_manifest.py", self.tmp / "none.json").returncode, 2)
        summary, report = inspect_manifest.inspect(good / "manifest.json")
        self.assertEqual(summary["permissions"], ["storage"])


if __name__ == "__main__":
    unittest.main()
