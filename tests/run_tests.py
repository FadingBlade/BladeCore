#!/usr/bin/env python3
"""BladeCore test entry point. Uses only the Python standard library.

1. Python tests (tests/unit/test_*.py, tests/integration/test_*.py) always run.
2. JavaScript unit tests (tests/unit/*.test.js) run with Node's built-in test
   runner ONLY if `node` is installed. Node is optional and never required by
   the project. When Node is missing this runner prints SKIPPED and exits
   nonzero unless --allow-skip-js is given, so a skipped suite is never
   mistaken for a pass.
"""
import argparse
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_python() -> bool:
    sys.path.insert(0, str(ROOT / "tools"))
    sys.path.insert(0, str(ROOT / "tests" / "fixtures"))
    suite = unittest.TestSuite()
    for sub in ("unit", "integration"):
        suite.addTests(unittest.defaultTestLoader.discover(str(ROOT / "tests" / sub), pattern="test_*.py"))
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    print(f"PYTHON: ran {result.testsRun}, failures {len(result.failures)}, errors {len(result.errors)}")
    return result.wasSuccessful()


def run_js(allow_skip: bool) -> bool:
    node = shutil.which("node")
    files = sorted(str(p) for p in (ROOT / "tests" / "unit").glob("*.test.js"))
    if not files:
        print("JS: no test files found")
        return False
    if not node:
        print("JS: SKIPPED (node not installed; Node is optional)")
        return allow_skip
    proc = subprocess.run([node, "--test", *files], cwd=ROOT)
    print(f"JS: node --test exit code {proc.returncode}")
    return proc.returncode == 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-skip-js", action="store_true", help="do not fail when Node is unavailable")
    args = parser.parse_args()
    py_ok = run_python()
    js_ok = run_js(args.allow_skip_js)
    print("RESULT:", "PASS" if py_ok and js_ok else "FAIL")
    return 0 if py_ok and js_ok else 1


if __name__ == "__main__":
    sys.exit(main())
