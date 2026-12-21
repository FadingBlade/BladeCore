// Optional automated browser smoke test for BladeTest. Requires Node.js and
// Playwright with a Chromium build; neither is needed by the project itself.
//
//   node tests/browser/chromium_smoke.cjs [path-to-unpacked-extension] [screenshot-dir]
//
// IMPORTANT: this exercises Playwright's bundled Chromium ONLY. It is not a
// substitute for manual testing in Google Chrome, Microsoft Edge and Brave
// (docs/BROWSER_TESTING.md), and its results must not be reported as such.

const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");

const extPath = path.resolve(process.argv[2] || path.join(__dirname, "../../dist/BladeTest-1.0.0"));
const shotDir = process.argv[3] ? path.resolve(process.argv[3]) : null;
const results = [];
const pageErrors = [];

function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
}
async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, true, typeof detail === "string" ? detail : "");
  } catch (err) {
    record(name, false, String(err.message || err).split("\n")[0]);
  }
}
function watch(page) {
  page.on("pageerror", (e) => pageErrors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push(`console.error: ${m.text()}`); });
}
async function launch(userDataDir) {
  return chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
  });
}
async function extensionId(ctx) {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
  return new URL(sw.url()).host;
}
const shot = async (page, name) => { if (shotDir) { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: path.join(shotDir, name) }); } };

(async () => {
  if (!fs.existsSync(path.join(extPath, "manifest.json"))) throw new Error(`No extension at ${extPath}`);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bladetest-profile-"));
  let ctx = await launch(userDataDir);
  const id = await extensionId(ctx);
  const base = `chrome-extension://${id}/`;
  console.log(`Chromium ${ctx.browser()?.version?.() ?? ""} | extension ${id}`);

  // ---------- popup ----------
  let popup = await ctx.newPage();
  watch(popup);
  await popup.goto(`${base}src/popup.html`);
  await popup.waitForSelector("h1:has-text('BladeTest')");
  await check("popup shows BladeCore version and guest mode", async () => {
    const text = await popup.locator("#app").innerText();
    if (!text.includes("1.0.0") || !text.includes("Guest mode")) throw new Error(text.slice(0, 200));
  });
  await check("popup reaches the service worker via validated messaging", async () => {
    await popup.waitForSelector("text=Responding", { timeout: 8000 });
  });
  await check("default theme is dark", async () => {
    const t = await popup.evaluate(() => document.documentElement.dataset.theme);
    if (t !== "dark") throw new Error(t);
  });
  await shot(popup, "popup-dark.png");
  await check("changing the theme to light applies and persists to storage", async () => {
    await popup.selectOption("select", "light");
    await popup.waitForSelector("text=Theme saved: light");
    const stored = await popup.evaluate(async () => (await chrome.storage.local.get("bladetest:s:theme"))["bladetest:s:theme"]);
    const t = await popup.evaluate(() => document.documentElement.dataset.theme);
    if (stored !== "light" || t !== "light") throw new Error(`stored=${stored} attr=${t}`);
  });
  await shot(popup, "popup-light.png");

  // ---------- service worker restart ----------
  await check("service worker can be stopped and restarts on the next message", async () => {
    const [sw] = ctx.serviceWorkers();
    const cdp = await ctx.newCDPSession(popup);
    await cdp.send("ServiceWorker.enable");
    let versionId = null;
    cdp.on("ServiceWorker.workerVersionUpdated", (e) => { for (const v of e.versions) if (v.scriptURL.includes("background.js")) versionId = v.versionId; });
    await cdp.send("ServiceWorker.stopAllWorkers");
    await new Promise((r) => setTimeout(r, 1500));
    const before = await popup.evaluate(async () => (await chrome.storage.session.get("bladetest:runtime:workerStarts"))["bladetest:runtime:workerStarts"]);
    const reply = await popup.evaluate(async () => {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
      return chrome.runtime.sendMessage({ type: "runtime.status", requestId: id, payload: null });
    });
    const after = await popup.evaluate(async () => (await chrome.storage.session.get("bladetest:runtime:workerStarts"))["bladetest:runtime:workerStarts"]);
    if (!reply || reply.ok !== true) throw new Error(`reply=${JSON.stringify(reply)}`);
    if (!(after > before)) throw new Error(`workerStarts before=${before} after=${after} (stopped=${!!sw})`);
    return `workerStarts ${before} -> ${after}`;
  });

  // ---------- message validation against a live worker ----------
  await check("worker rejects unknown types, bad payloads and invalid envelopes", async () => {
    const send = (msg) => popup.evaluate((m) => chrome.runtime.sendMessage(m), msg);
    const rid = "0123456789abcdef";
    const unknown = await send({ type: "evil.command", requestId: rid, payload: null });
    const badPayload = await send({ type: "runtime.status", requestId: rid, payload: { x: 1 } });
    const badEnv = await send({ type: "runtime.status", requestId: "x", payload: null });
    const codes = [unknown.error.code, badPayload.error.code, badEnv.error.code].join(",");
    if (codes !== "unknown_type,invalid_payload,invalid_message") throw new Error(codes);
  });

  // ---------- options page ----------
  const opt = await ctx.newPage();
  watch(opt);
  await opt.goto(`${base}src/options.html`);
  await opt.waitForSelector("h1:has-text('BladeTest')");
  await check("options page applies the stored (light) theme", async () => {
    const t = await opt.evaluate(() => document.documentElement.dataset.theme);
    if (t !== "light") throw new Error(t);
  });
  await shot(opt, "options-settings-light.png");

  await check("tabs: keyboard arrows move selection", async () => {
    // Scope to the page-level tablist: the Components tab contains a nested example tablist.
    const main = opt.locator('[role=tablist][aria-label="BladeTest sections"] > [role=tab][aria-selected=true]');
    await main.focus();
    await opt.keyboard.press("ArrowRight");
    const label = await main.innerText();
    if (label !== "Events & logging") throw new Error(label);
  });

  await check("events: failing handlers are isolated and logging redacts secrets", async () => {
    await opt.click("text=Emit demo event");
    await opt.waitForSelector("text=invoked 3 handlers");
    await opt.click("text=Write sample log entries");
    const text = await opt.locator("pre.bt-pre").innerText();
    if (text.includes("SHOULD_NOT_APPEAR") || text.includes("abc.def.ghi") || text.includes("frag")) throw new Error("secret leaked into log view");
    if (!text.includes("[REDACTED]")) throw new Error("no redaction marker");
    if (text.includes("Debug entry")) throw new Error("debug entry recorded while debug is off");
  });

  await opt.click("[role=tab]:has-text('Network')");
  await check("network test is disabled by default and makes no request", async () => {
    const disabled = await opt.locator("button:has-text('Run connectivity test')").isDisabled();
    if (!disabled) throw new Error("run button enabled by default");
  });

  await check("offline: network test reports offline while local UI keeps working", async () => {
    await opt.locator(".blade-switch:has-text('Enable the API connectivity test') input").check();
    await opt.fill("input[placeholder^='https://your-dev']", "https://dev.example");
    await ctx.setOffline(true);
    await opt.evaluate(() => window.dispatchEvent(new Event("offline")));
    try {
      await opt.click("button:has-text('Run connectivity test')");
      await opt.waitForSelector("text=You appear to be offline");
    } finally {
      await ctx.setOffline(false);
    }
  });
  await check("permission denial (SIMULATED: request stubbed to false) degrades gracefully", async () => {
    await opt.evaluate(() => { chrome.permissions.contains = async () => false; chrome.permissions.request = async () => false; });
    await opt.click("button:has-text('Run connectivity test')");
    await opt.waitForSelector("text=Permission not granted");
    await opt.click("button:has-text('Enable notifications')");
    await opt.waitForSelector("text=Notifications were not allowed");
    // Leave the feature off again so later checks see defaults.
    await opt.locator(".blade-switch:has-text('Enable the API connectivity test') input").uncheck();
  });

  await check("system theme follows prefers-color-scheme; reduced motion disables animation", async () => {
    const bg = () => opt.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const prev = await opt.evaluate(() => document.documentElement.dataset.theme);
    await opt.evaluate(() => document.documentElement.setAttribute("data-theme", "system"));
    await opt.emulateMedia({ colorScheme: "dark" });
    const dark = await bg();
    await opt.emulateMedia({ colorScheme: "light" });
    const light = await bg();
    await opt.evaluate((t) => document.documentElement.setAttribute("data-theme", t), prev);
    if (dark !== "rgb(16, 19, 24)" || light !== "rgb(245, 247, 250)") throw new Error(`dark=${dark} light=${light}`);
    await opt.emulateMedia({ reducedMotion: "reduce" });
    const dur = await opt.evaluate(() => { const el = document.createElement("span"); el.className = "blade-spinner"; document.body.appendChild(el); const d = getComputedStyle(el).animationDuration; el.remove(); return d; });
    await opt.emulateMedia({ reducedMotion: "no-preference" });
    if (parseFloat(dur) > 0.001) throw new Error(`animationDuration=${dur}`);
  });
  await opt.click("[role=tab]:has-text('Account')");
  await check("account: mock provider is labelled; connect and disconnect work", async () => {
    await opt.waitForSelector("text=Mock provider");
    await opt.waitForSelector("text=Guest mode");
    await opt.click("button:has-text('Connect (mock account)')");
    await opt.waitForSelector("text=Connected (mock)", { timeout: 5000 });
    await opt.click("button:has-text('Disconnect')");
    await opt.waitForSelector("text=Back in guest mode");
  });

  await opt.click("[role=tab]:has-text('Diagnostics')");
  await check("diagnostics: every framework compatibility check passes", async () => {
    await opt.waitForSelector("text=Framework compatibility report");
    const rows = await opt.locator("table.bt-table").nth(2).locator("tbody tr").allInnerTexts();
    const failed = rows.filter((r) => !/Pass/.test(r));
    if (!rows.length || failed.length) throw new Error(`failed: ${failed.join(" | ")}`);
    return `${rows.length} checks`;
  });
  await check("diagnostics: capability report reflects real API presence", async () => {
    const caps = await opt.evaluate(() => ({ local: !!chrome.storage?.local, sync: !!chrome.storage?.sync, notif: !!chrome.notifications, alarms: !!chrome.alarms }));
    const rows = await opt.locator("table.bt-table").nth(1).locator("tbody tr").allInnerTexts();
    const find = (label) => rows.find((r) => r.startsWith(label)) || "";
    const expectOk = (label, present) => { if (/Not available/.test(find(label)) === present) throw new Error(`${label}: present=${present} row=${find(label)}`); };
    expectOk("chrome.storage.local", caps.local);
    expectOk("chrome.storage.sync", caps.sync);
    expectOk("chrome.notifications", caps.notif);
    expectOk("chrome.alarms", caps.alarms);
  });
  await shot(opt, "options-diagnostics.png");

  await check("diagnostics export contains no secrets", async () => {
    const [download] = await Promise.all([opt.waitForEvent("download"), opt.click("button:has-text('Export diagnostics')")]);
    const text = fs.readFileSync(await download.path(), "utf8");
    JSON.parse(text);
    fs.writeFileSync(path.join(os.tmpdir(), "bladetest-diag-export.json"), text);
    // Check for secret VALUES. The redactor intentionally keeps labels such as "Bearer [REDACTED]".
    if (/SHOULD_NOT_APPEAR|abc\.def\.ghi|token=|#frag/.test(text)) throw new Error("secret value found in export");
    if (!text.includes("[REDACTED]")) throw new Error("expected redaction markers were missing; sample entries not exercised");
  });

  await opt.click("[role=tab]:has-text('Components')");
  await check("components tab renders and the dialog restores focus", async () => {
    await opt.waitForSelector("h3:has-text('Buttons')");
    const open = opt.locator("button:has-text('Open dialog')");
    await open.focus();
    await open.press("Enter");
    await opt.waitForSelector("dialog[open]");
    await opt.keyboard.press("Escape");
    await opt.waitForSelector("text=Dialog result: dismissed");
    const focused = await opt.evaluate(() => document.activeElement?.textContent);
    if (focused !== "Open dialog") throw new Error(`focus on: ${focused}`);
  });
  await shot(opt, "options-components.png");

  await opt.click("[role=tab]:has-text('Settings')");
  await check("settings: reset asks for confirmation; cancel keeps data, confirm resets", async () => {
    await opt.click("button:has-text('Reset to defaults')");
    await opt.waitForSelector("dialog[open]");
    await opt.click("dialog button:has-text('Cancel')");
    let stored = await opt.evaluate(async () => (await chrome.storage.local.get("bladetest:s:theme"))["bladetest:s:theme"]);
    if (stored !== "light") throw new Error(`cancel changed data: ${stored}`);
    await opt.click("button:has-text('Reset to defaults')");
    await opt.click("dialog button:has-text('Reset settings')");
    await opt.waitForSelector("text=Settings were reset to defaults.");
    stored = await opt.evaluate(async () => (await chrome.storage.local.get("bladetest:s:theme"))["bladetest:s:theme"]);
    const t = await opt.evaluate(() => document.documentElement.dataset.theme);
    if (stored !== undefined || t !== "dark") throw new Error(`stored=${stored} theme=${t}`);
  });

  await check("settings: import rejects invalid files and applies valid ones", async () => {
    const file = path.join(userDataDir, "bad.json");
    fs.writeFileSync(file, JSON.stringify({ format: "bladecore-settings", namespace: "bladetest", schemaVersion: 1, settings: { theme: "neon" } }));
    await opt.setInputFiles("#bt-import-file", file);
    await opt.waitForSelector("text=Reference");
    const good = path.join(userDataDir, "good.json");
    fs.writeFileSync(good, JSON.stringify({ format: "bladecore-settings", namespace: "bladetest", schemaVersion: 1, settings: { theme: "light" } }));
    await opt.setInputFiles("#bt-import-file", good);
    await opt.waitForSelector("text=Imported 1 settings");
    const t = await opt.evaluate(() => document.documentElement.dataset.theme);
    if (t !== "light") throw new Error(t);
  });

  // ---------- persistence across a full browser restart ----------
  await ctx.close();
  ctx = await launch(userDataDir);
  const id2 = await extensionId(ctx);
  await check("theme persists after closing and reopening the browser", async () => {
    const p = await ctx.newPage();
    watch(p);
    await p.goto(`chrome-extension://${id2}/src/popup.html`);
    await p.waitForSelector("h1:has-text('BladeTest')");
    const t = await p.evaluate(() => document.documentElement.dataset.theme);
    if (t !== "light") throw new Error(t);
  });
  await ctx.close();

  await check("no uncaught errors, console errors or CSP violations in any page", async () => {
    if (pageErrors.length) throw new Error(pageErrors.slice(0, 3).join(" | "));
  });

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nBROWSER SMOKE (Chromium only): ${results.length - failed}/${results.length} passed`);
  fs.rmSync(userDataDir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error("FATAL", err); process.exit(2); });
