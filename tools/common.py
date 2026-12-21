"""Shared logic for BladeCore tooling: staging, static validation, ZIP helpers.

Design rules
  * Standard library only. No Node.js or npm.
  * The tools read and copy files; they NEVER execute extension code.
  * Output is deterministic: sorted paths, fixed ZIP timestamps, no absolute
    paths or build times recorded anywhere.

Project layout expected by the tools
  <project>/manifest.json     Manifest V3 manifest
  <project>/bladecore.json    {"product": "...", "bladeCoreVersion": "1.0.0", "modules": ["core", ...]}
  <project>/...               product sources and assets

bladecore.json is a separate file (not a manifest key) because browsers warn
about unrecognised manifest keys.

Staging copies the product files, then copies the required BladeCore modules
to <stage>/vendor/bladecore/<module>/..., preserving the relative layout so
that imports such as "../utilities/ids.js" keep working.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from typing import Dict, Iterable, List, Optional, Set

REPO_ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = REPO_ROOT / "src"
VENDOR_REL = "vendor/bladecore"

# Product files that never belong in a release package.
EXCLUDE_DIRS = {"tests", "test", "node_modules", "__pycache__", ".git", ".github", ".vscode", ".idea", "dist", "docs"}
EXCLUDE_FILES = {"bladecore.json", "readme.md", "changelog.md", "contributing.md", "package.json", "package-lock.json", ".gitignore", ".ds_store", "thumbs.db"}
EXCLUDE_SUFFIXES = {".md", ".map", ".pyc", ".pem", ".key", ".p12", ".pfx", ".crx", ".zip", ".log", ".bak", ".swp", ".orig"}
# Never package these, even if they were force-added to a project.
SECRET_NAMES = re.compile(r"(^\.env)|(secret)|(credential)|(id_rsa)|(\.npmrc$)", re.I)
VENDOR_EXTS = {".js", ".css"}

BROAD_HOSTS = {"<all_urls>", "*://*/*", "http://*/*", "https://*/*", "*://*/", "file:///*"}
SENSITIVE_PERMISSIONS = {
    "tabs", "history", "cookies", "webRequest", "webNavigation", "downloads", "management",
    "nativeMessaging", "debugger", "proxy", "privacy", "bookmarks", "topSites", "browsingData",
    "clipboardRead", "geolocation", "desktopCapture", "tabCapture", "pageCapture", "contentSettings",
    "declarativeNetRequestFeedback", "webRequestBlocking", "identity.email", "sessions", "readingList",
}
KNOWN_PERMISSIONS = SENSITIVE_PERMISSIONS | {
    "activeTab", "alarms", "contextMenus", "declarativeNetRequest", "declarativeNetRequestWithHostAccess",
    "favicon", "fontSettings", "gcm", "identity", "idle", "notifications", "offscreen", "power",
    "scripting", "sidePanel", "storage", "system.cpu", "system.display", "system.memory", "tts",
    "unlimitedStorage", "webAuthenticationProxy", "background", "clipboardWrite", "printing", "search",
    "tabGroups", "action", "windows", "runtime",
}
VERSION_RE = re.compile(r"^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$")
SEMVER_RE = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$")
SECRET_PATTERNS = [
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "AWS access key id"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b"), "GitHub token"),
    (re.compile(r"(?i)\bclient_secret\b\s*[:=]\s*[\"'][^\"']{6,}"), "client secret"),
]


class Report:
    """Collects validation results. A run is successful only if there are no errors."""

    def __init__(self) -> None:
        self.errors: List[str] = []
        self.warnings: List[str] = []
        self.checks: List[str] = []

    def error(self, msg: str) -> None:
        self.errors.append(msg)

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)

    def checked(self, name: str) -> None:
        self.checks.append(name)

    @property
    def ok(self) -> bool:
        return not self.errors

    def to_dict(self) -> Dict[str, object]:
        return {"ok": self.ok, "errors": sorted(self.errors), "warnings": sorted(self.warnings), "checks": sorted(self.checks)}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path: Path, report: Optional[Report] = None) -> Optional[dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        if report:
            report.error(f"{path.name}: file not found")
        return None
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        if report:
            report.error(f"{path.name}: invalid JSON ({exc})")
        return None
    if not isinstance(data, dict):
        if report:
            report.error(f"{path.name}: top level must be a JSON object")
        return None
    return data


def read_version() -> str:
    return (REPO_ROOT / "VERSION").read_text(encoding="utf-8").strip()


# --------------------------------------------------------------------------
# JavaScript scanning (heuristic, defence in depth; not a JS parser)
# --------------------------------------------------------------------------

def strip_js_comments(src: str) -> str:
    """Remove // and /* */ comments while keeping string contents.

    Quotes inside regex literals can confuse this scanner; to limit damage,
    non-template strings end at a newline so one confusing line cannot hide
    the rest of the file. Heuristic by design.
    """
    out: List[str] = []
    i, n = 0, len(src)
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            while i < n and src[i] != "\n":
                i += 1
        elif ch == "/" and nxt == "*":
            end = src.find("*/", i + 2)
            i = n if end == -1 else end + 2
            out.append(" ")
        elif ch in "'\"`":
            quote = ch
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                out.append(c)
                i += 1
                if c == "\\" and i < n:
                    out.append(src[i])
                    i += 1
                elif c == quote:
                    break
                elif c == "\n" and quote != "`":
                    break
        else:
            out.append(ch)
            i += 1
    return "".join(out)


_IMPORT_FROM = re.compile(r"""(?:^|[\s;{}])(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?["']([^"']+)["']""", re.S)
_IMPORT_SIDE = re.compile(r"""(?:^|[\s;{}])import\s*["']([^"']+)["']""")
_IMPORT_DYNAMIC = re.compile(r"""\bimport\s*\(\s*["']([^"']+)["']\s*\)""")
_IMPORT_SCRIPTS = re.compile(r"\bimportScripts\s*\(([^)]*)\)")
_STRING = re.compile(r"""["']([^"']*)["']""")
_REMOTE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:)?//|^(?:https?|ftp|wss?|data|blob|javascript):", re.I)

JS_ERROR_PATTERNS = [
    (re.compile(r"(?<![\w$.])eval\s*\("), "use of eval()"),
    (re.compile(r"\bnew\s+Function\s*\("), "use of new Function()"),
    (re.compile(r"(?<![\w$.])Function\s*\(\s*[\"'`]"), "use of Function() constructor"),
    (re.compile(r"\bset(?:Timeout|Interval)\s*\(\s*[\"'`]"), "setTimeout/setInterval with a string (implicit eval)"),
]
JS_WARN_PATTERNS = [
    (re.compile(r"\.(?:innerHTML|outerHTML)\s*="), "assignment to innerHTML/outerHTML (XSS risk); prefer textContent/DOM APIs"),
    (re.compile(r"\binsertAdjacentHTML\s*\("), "insertAdjacentHTML (XSS risk)"),
    (re.compile(r"\bdocument\.write\s*\("), "document.write"),
    (re.compile(r"\bWebAssembly\b"), "WebAssembly use; ensure the module is packaged locally and CSP allows it"),
]


def js_import_specifiers(code: str) -> List[str]:
    specs: List[str] = []
    specs += _IMPORT_FROM.findall(code)
    specs += _IMPORT_SIDE.findall(code)
    specs += _IMPORT_DYNAMIC.findall(code)
    for args in _IMPORT_SCRIPTS.findall(code):
        specs += _STRING.findall(args)
    seen: List[str] = []
    for s in specs:
        if s not in seen:
            seen.append(s)
    return seen


def resolve_local(root: Path, base_file: Path, spec: str) -> Optional[Path]:
    """Resolve a local reference to a path inside root, or None if it escapes root."""
    spec = spec.split("#", 1)[0].split("?", 1)[0]
    target = (root / spec.lstrip("/")) if spec.startswith("/") else (base_file.parent / spec)
    try:
        resolved = Path(_normalize(target))
        resolved.relative_to(root)
    except ValueError:
        return None
    return resolved


def _normalize(p: Path) -> str:
    import os
    return os.path.normpath(str(p))


def scan_js_file(root: Path, path: Path, report: Report) -> None:
    rel = path.relative_to(root).as_posix()
    try:
        raw = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        report.error(f"{rel}: not valid UTF-8")
        return
    scan_secrets(rel, raw, report)
    code = strip_js_comments(raw)
    for pattern, label in JS_ERROR_PATTERNS:
        if pattern.search(code):
            report.error(f"{rel}: {label} is not allowed")
    for pattern, label in JS_WARN_PATTERNS:
        if pattern.search(code):
            report.warn(f"{rel}: {label}")
    for spec in js_import_specifiers(code):
        if _REMOTE.match(spec):
            report.error(f"{rel}: remote or non-local code reference \"{spec}\" is not allowed")
        elif spec.startswith((".", "/")):
            target = resolve_local(root, path, spec)
            if target is None:
                report.error(f"{rel}: import \"{spec}\" escapes the extension package")
            elif not target.is_file():
                report.error(f"{rel}: import \"{spec}\" does not exist in the package")
        else:
            report.error(f"{rel}: bare import \"{spec}\" cannot be resolved inside an extension")


def scan_secrets(rel: str, text: str, report: Report) -> None:
    for pattern, label in SECRET_PATTERNS:
        if pattern.search(text):
            report.error(f"{rel}: possible {label} committed in source")


# --------------------------------------------------------------------------
# HTML scanning
# --------------------------------------------------------------------------

class _HtmlScan(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.refs: List[tuple] = []  # (kind, tag, url)
        self.problems: List[str] = []
        self._in_script = False
        self._script_attrs: Dict[str, str] = {}
        self._script_text: List[str] = []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        for name in a:
            if name.startswith("on"):
                self.problems.append(f"inline event handler attribute \"{name}\" on <{tag}>")
        for name in ("href", "src", "action", "formaction"):
            if name in a and a[name].strip().lower().startswith("javascript:"):
                self.problems.append(f"javascript: URL in <{tag} {name}>")
        if tag == "script":
            self._in_script = True
            self._script_attrs = a
            self._script_text = []
            if "src" in a:
                self.refs.append(("script", tag, a["src"]))
        elif tag == "link" and "href" in a:
            rel = a.get("rel", "").lower()
            kind = "style" if "stylesheet" in rel or "modulepreload" in rel or "preload" in rel else "other"
            self.refs.append((kind, tag, a["href"]))
        elif tag in ("img", "source", "audio", "video", "track", "embed") and "src" in a:
            self.refs.append(("media", tag, a["src"]))
        elif tag in ("iframe", "frame", "object") and ("src" in a or "data" in a):
            self.refs.append(("frame", tag, a.get("src") or a.get("data", "")))

    def handle_data(self, data):
        if self._in_script:
            self._script_text.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._in_script:
            self._in_script = False
            body = "".join(self._script_text).strip()
            stype = self._script_attrs.get("type", "").lower()
            if body and "src" not in self._script_attrs and stype not in ("application/json", "application/ld+json"):
                self.problems.append("inline <script> content (blocked by extension CSP); move it to a packaged .js file")


def scan_html_file(root: Path, path: Path, report: Report) -> None:
    rel = path.relative_to(root).as_posix()
    try:
        text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        report.error(f"{rel}: not valid UTF-8")
        return
    scan_secrets(rel, text, report)
    parser = _HtmlScan()
    parser.feed(text)
    for problem in parser.problems:
        report.error(f"{rel}: {problem}")
    for kind, tag, url in parser.refs:
        url = url.strip()
        if not url or url.startswith("#"):
            continue
        if _REMOTE.match(url):
            if kind in ("script", "style", "frame", "other"):
                report.error(f"{rel}: remote <{tag}> resource \"{url}\" is not allowed")
            else:
                report.warn(f"{rel}: remote <{tag}> resource \"{url}\" (network request at load time)")
            continue
        target = resolve_local(root, path, url)
        if target is None:
            report.error(f"{rel}: reference \"{url}\" escapes the extension package")
        elif not target.is_file():
            report.error(f"{rel}: referenced file \"{url}\" does not exist")


# --------------------------------------------------------------------------
# Manifest validation
# --------------------------------------------------------------------------

def is_broad_host(pattern: str) -> bool:
    p = pattern.strip()
    return p in BROAD_HOSTS or bool(re.match(r"^(\*|https?)://\*/", p))


def looks_like_host_pattern(p: str) -> bool:
    return p == "<all_urls>" or "://" in p


def manifest_file_refs(m: dict) -> List[tuple]:
    """Return (description, relative path) for every file a manifest references."""
    refs: List[tuple] = []

    def add(desc: str, value) -> None:
        if isinstance(value, str) and value:
            refs.append((desc, value))

    def add_icons(desc: str, value) -> None:
        if isinstance(value, str):
            add(desc, value)
        elif isinstance(value, dict):
            for size, p in value.items():
                add(f"{desc}[{size}]", p)

    bg = m.get("background")
    if isinstance(bg, dict):
        add("background.service_worker", bg.get("service_worker"))
    for key in ("action", "browser_action", "page_action"):
        act = m.get(key)
        if isinstance(act, dict):
            add(f"{key}.default_popup", act.get("default_popup"))
            add_icons(f"{key}.default_icon", act.get("default_icon"))
    add_icons("icons", m.get("icons"))
    add("options_page", m.get("options_page"))
    ou = m.get("options_ui")
    if isinstance(ou, dict):
        add("options_ui.page", ou.get("page"))
    over = m.get("chrome_url_overrides")
    if isinstance(over, dict):
        for k, v in over.items():
            add(f"chrome_url_overrides.{k}", v)
    sp = m.get("side_panel")
    if isinstance(sp, dict):
        add("side_panel.default_path", sp.get("default_path"))
    for i, cs in enumerate(m.get("content_scripts") or []):
        if isinstance(cs, dict):
            for key in ("js", "css"):
                for p in cs.get(key) or []:
                    add(f"content_scripts[{i}].{key}", p)
    for i, war in enumerate(m.get("web_accessible_resources") or []):
        if isinstance(war, dict):
            for p in war.get("resources") or []:
                if isinstance(p, str) and not any(c in p for c in "*?"):
                    add(f"web_accessible_resources[{i}]", p)
    return refs


def validate_manifest(root: Path, report: Report) -> Optional[dict]:
    m = read_json(root / "manifest.json", report)
    if m is None:
        return None
    report.checked("manifest-json")
    if m.get("manifest_version") != 3:
        report.error("manifest.json: manifest_version must be 3")
    for key in ("name", "version", "description"):
        if not isinstance(m.get(key), str) or not m.get(key, "").strip():
            report.error(f"manifest.json: \"{key}\" is required and must be a non-empty string")
    version = m.get("version")
    if isinstance(version, str):
        if not VERSION_RE.match(version) or any(int(x) > 65535 for x in version.split(".")):
            report.error(f"manifest.json: version \"{version}\" is not a valid browser extension version (1-4 integers 0-65535, no leading zeros)")
    if "update_url" in m:
        report.error("manifest.json: \"update_url\" must not be set; browser stores handle updates")
    if "background" in m:
        bg = m["background"]
        if not isinstance(bg, dict) or not isinstance(bg.get("service_worker"), str):
            report.error("manifest.json: background must use \"service_worker\" (Manifest V3)")
        elif "scripts" in bg or "page" in bg:
            report.error("manifest.json: background pages/scripts are not allowed in Manifest V3")
    report.checked("manifest-basics")

    # Permissions
    perms = m.get("permissions") or []
    optional = m.get("optional_permissions") or []
    for field, value in (("permissions", perms), ("optional_permissions", optional)):
        if not isinstance(value, list) or not all(isinstance(p, str) for p in value):
            report.error(f"manifest.json: {field} must be a list of strings")
    perms = [p for p in perms if isinstance(p, str)] if isinstance(perms, list) else []
    optional = [p for p in optional if isinstance(p, str)] if isinstance(optional, list) else []
    for p in perms:
        if looks_like_host_pattern(p):
            report.warn(f"manifest.json: host pattern \"{p}\" belongs in host_permissions, not permissions")
        elif p not in KNOWN_PERMISSIONS:
            report.warn(f"manifest.json: unrecognised permission \"{p}\"")
        if p in SENSITIVE_PERMISSIONS:
            report.warn(f"manifest.json: sensitive permission \"{p}\" requested at install; prefer optional_permissions if possible")
    for p in optional:
        if p not in KNOWN_PERMISSIONS and not looks_like_host_pattern(p):
            report.warn(f"manifest.json: unrecognised optional permission \"{p}\"")

    hosts = m.get("host_permissions") or []
    if not isinstance(hosts, list) or not all(isinstance(h, str) for h in hosts):
        report.error("manifest.json: host_permissions must be a list of strings")
        hosts = []
    for h in hosts + [p for p in perms if looks_like_host_pattern(p)]:
        if is_broad_host(h):
            report.error(f"manifest.json: broad host permission \"{h}\" requires independent review; use specific hosts or optional_host_permissions")
    for h in m.get("optional_host_permissions") or []:
        if isinstance(h, str) and is_broad_host(h):
            report.warn(f"manifest.json: optional broad host permission \"{h}\" (user-granted at runtime)")
    for i, cs in enumerate(m.get("content_scripts") or []):
        for pat in (cs.get("matches") or []) if isinstance(cs, dict) else []:
            if isinstance(pat, str) and is_broad_host(pat):
                report.error(f"manifest.json: content_scripts[{i}] matches broad pattern \"{pat}\"")
    ec = m.get("externally_connectable")
    if isinstance(ec, dict) and any(isinstance(x, str) and is_broad_host(x) for x in ec.get("matches") or []):
        report.error("manifest.json: externally_connectable allows all sites")
    report.checked("manifest-permissions")

    # Content Security Policy
    csp = m.get("content_security_policy")
    if csp is not None:
        if not isinstance(csp, dict):
            report.error("manifest.json: content_security_policy must be an object with extension_pages (Manifest V3)")
        else:
            for context, policy in csp.items():
                check_csp(f"content_security_policy.{context}", policy, report)
    report.checked("manifest-csp")

    # File references
    for desc, rel in manifest_file_refs(m):
        if _REMOTE.match(rel):
            report.error(f"manifest.json: {desc} must be a packaged local file, not \"{rel}\"")
            continue
        target = resolve_local(root, root / "manifest.json", rel)
        if target is None:
            report.error(f"manifest.json: {desc} \"{rel}\" escapes the package")
        elif not target.is_file():
            report.error(f"manifest.json: {desc} references missing file \"{rel}\"")
    report.checked("manifest-file-references")
    return m


def check_csp(label: str, policy, report: Report) -> None:
    if not isinstance(policy, str):
        report.error(f"manifest.json: {label} must be a string")
        return
    for directive in [d.strip() for d in policy.split(";") if d.strip()]:
        name, *tokens = directive.split()
        if name not in ("script-src", "default-src", "object-src", "script-src-elem", "worker-src"):
            continue
        for tok in tokens:
            low = tok.lower()
            if low in ("'self'", "'none'"):
                continue
            if low == "'wasm-unsafe-eval'":
                report.warn(f"manifest.json: {label} allows WebAssembly compilation; confirm it is needed")
            elif low in ("'unsafe-eval'", "'unsafe-inline'"):
                report.error(f"manifest.json: {label} must not contain {tok}")
            else:
                report.error(f"manifest.json: {label} {name} allows non-local source \"{tok}\"")


def validate_bladecore_config(project: Path, manifest: Optional[dict], report: Report) -> Optional[dict]:
    cfg = read_json(project / "bladecore.json", report)
    if cfg is None:
        return None
    ver = cfg.get("bladeCoreVersion")
    if not isinstance(ver, str) or not SEMVER_RE.match(ver):
        report.error("bladecore.json: bladeCoreVersion must be a semantic version")
    if not isinstance(cfg.get("product"), str) or not cfg.get("product"):
        report.error("bladecore.json: product is required")
    mods = cfg.get("modules")
    if not isinstance(mods, list) or not mods or not all(isinstance(x, str) for x in mods):
        report.error("bladecore.json: modules must be a non-empty list of module names")
    else:
        available = available_modules()
        for mod in mods:
            if mod not in available:
                report.error(f"bladecore.json: unknown BladeCore module \"{mod}\" (available: {', '.join(sorted(available))})")
    report.checked("bladecore-config")
    return cfg


# --------------------------------------------------------------------------
# BladeCore module resolution and staging
# --------------------------------------------------------------------------

def available_modules(core_src: Path = SRC_DIR) -> Set[str]:
    return {p.name for p in core_src.iterdir() if p.is_dir()}


def module_dependencies(module: str, core_src: Path = SRC_DIR) -> Set[str]:
    """Modules that `module` imports, found by reading its source (never executing it)."""
    deps: Set[str] = set()
    base = core_src / module
    for js in sorted(base.rglob("*.js")):
        code = strip_js_comments(js.read_text(encoding="utf-8"))
        for spec in js_import_specifiers(code):
            if not spec.startswith("."):
                continue
            target = Path(_normalize(js.parent / spec))
            try:
                top = target.relative_to(core_src).parts[0]
            except ValueError:
                continue
            if top != module:
                deps.add(top)
    return deps


def module_closure(modules: Iterable[str], core_src: Path = SRC_DIR) -> List[str]:
    """Requested modules plus everything they import, sorted."""
    result: Set[str] = set()
    stack = list(modules)
    while stack:
        mod = stack.pop()
        if mod in result:
            continue
        if not (core_src / mod).is_dir():
            raise ValueError(f"unknown BladeCore module: {mod}")
        result.add(mod)
        stack.extend(module_deps for module_deps in module_dependencies(mod, core_src))
    return sorted(result)


def project_files(project: Path) -> List[Path]:
    """Product files that go into the package, sorted by relative POSIX path."""
    files: List[Path] = []
    vendor_prefix = PurePosixPath(VENDOR_REL).parts
    for path in project.rglob("*"):
        if not path.is_file() or path.is_symlink():
            continue
        rel = path.relative_to(project)
        parts = rel.parts
        if parts[: len(vendor_prefix)] == vendor_prefix:
            continue  # regenerated from the BladeCore source on every stage
        if any(part.lower() in EXCLUDE_DIRS or part.startswith(".") for part in parts[:-1]):
            continue
        name = path.name.lower()
        if name in EXCLUDE_FILES or name.startswith(".") or path.suffix.lower() in EXCLUDE_SUFFIXES or SECRET_NAMES.search(path.name):
            continue
        files.append(path)
    return sorted(files, key=lambda p: p.relative_to(project).as_posix())


def stage_project(project: Path, dest: Path, core_root: Path = REPO_ROOT) -> Dict[str, object]:
    """Copy product files and required BladeCore modules into dest (created fresh).

    Returns {"bladeCoreVersion", "modules"}. Raises ValueError on configuration problems.
    """
    project = project.resolve()
    cfg = read_json(project / "bladecore.json")
    if cfg is None:
        raise ValueError("bladecore.json is missing or invalid")
    declared = cfg.get("bladeCoreVersion")
    core_version = (core_root / "VERSION").read_text(encoding="utf-8").strip()
    if declared != core_version:
        raise ValueError(f"project pins BladeCore {declared} but the available source release is {core_version}")
    core_src = core_root / "src"
    modules = module_closure(cfg.get("modules") or [], core_src)

    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    for path in project_files(project):
        target = dest / path.relative_to(project)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
    vendor = dest / VENDOR_REL
    for mod in modules:
        for src in sorted((core_src / mod).rglob("*")):
            if src.is_file() and src.suffix in VENDOR_EXTS:
                target = vendor / mod / src.relative_to(core_src / mod)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, target)
    # Generated, so the extension can display the exact bundled BladeCore version.
    vendor.mkdir(parents=True, exist_ok=True)
    (vendor / "version.js").write_text(f'export const BLADECORE_VERSION = "{core_version}";\n', encoding="utf-8")
    return {"bladeCoreVersion": core_version, "modules": modules}


# --------------------------------------------------------------------------
# Whole-tree validation
# --------------------------------------------------------------------------

def list_tree(root: Path) -> List[str]:
    return sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())


def validate_tree(root: Path, report: Report, product_cfg: Optional[dict] = None) -> Optional[dict]:
    """Validate a staged (or unpacked) extension directory."""
    manifest = validate_manifest(root, report)
    files = list_tree(root)
    for rel in files:
        path = root / rel
        low = rel.lower()
        parts = PurePosixPath(rel).parts
        if any(p.startswith(".") for p in parts) or SECRET_NAMES.search(parts[-1]) or path.suffix.lower() in {".pem", ".key", ".p12", ".pfx"}:
            report.error(f"{rel}: file must not be included in a release package")
        if parts[0].lower() in {"tests", "test", "docs", "node_modules"}:
            report.error(f"{rel}: development-only file must not be included in a release package")
        if low.endswith(".js") or low.endswith(".mjs"):
            scan_js_file(root, path, report)
        elif low.endswith((".html", ".htm")):
            scan_html_file(root, path, report)
        elif low.endswith((".json", ".css", ".svg", ".txt")):
            try:
                scan_secrets(rel, path.read_text(encoding="utf-8"), report)
            except UnicodeDecodeError:
                report.error(f"{rel}: not valid UTF-8")
            if low.endswith(".css") and re.search(r"@import\s+(?:url\()?\s*[\"']?(?:https?:)?//", path.read_text(encoding="utf-8"), re.I):
                report.error(f"{rel}: remote @import is not allowed")
            if low.endswith(".svg") and re.search(r"<script|\son\w+\s*=", path.read_text(encoding="utf-8"), re.I):
                report.error(f"{rel}: SVG contains script or event handlers")
    report.checked("html-scan")
    report.checked("js-scan")
    report.checked("package-contents")
    if manifest and product_cfg and isinstance(manifest.get("version"), str):
        report.checked("product-config")
    return manifest


# --------------------------------------------------------------------------
# Deterministic ZIP
# --------------------------------------------------------------------------

ZIP_EPOCH = (1980, 1, 1, 0, 0, 0)


def create_zip(stage: Path, zip_path: Path) -> List[str]:
    """Write a ZIP whose names, order, timestamps and permissions are fixed.

    Remaining nondeterminism: the DEFLATE byte stream can differ between
    zlib versions. File contents and the file list are always identical.
    """
    names = list_tree(stage)
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name in names:
            info = zipfile.ZipInfo(name, date_time=ZIP_EPOCH)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.create_system = 3
            zf.writestr(info, (stage / name).read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return names
