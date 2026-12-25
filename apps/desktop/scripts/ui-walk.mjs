// Walks the installed app's own window as a person would and says what is slow, broken or missing: every Settings page,
// every menu and picker on it, themes and wallpapers, a new chat and its model picker. It writes a picture of each step.
//   node scripts/ui-walk.mjs --app <executable> --out <folder> [--part settings|appearance|chat] [--expect-agent OpenCode]
//     [--send] --playwright <folder of playwright-core>
// The parts can run side by side. --send has the agent answer one short message for real, on its free model.
// The app runs on a throwaway profile, with sign-in off (FERRYMAN_AUTH_FILE names an empty one).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const arg = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
const win = process.platform === "win32";
const out = resolve(arg("out"));
const { chromium } = createRequire(import.meta.url)(resolve(arg("playwright")));
mkdirSync(out, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), "ferryman-walk-"));
const data = join(temp, "data");
writeFileSync(join(temp, "auth.json"), "{}");
mkdirSync(join(temp, "project"));
spawnSync("git", ["init", "-q", join(temp, "project")]);
const env = { ...process.env, FERRYMAN_AUTH_FILE: join(temp, "auth.json"), FERRYMAN_NO_MOVE: "1", HOME: temp, ...(win ? { USERPROFILE: temp } : {}) };
const part = arg("part");
const does = (name) => part === undefined || part === name;
const port = { settings: 9388, appearance: 9389, chat: 9390 }[part] ?? 9391;
const child = spawn(resolve(arg("app")), [`--remote-debugging-port=${port}`, `--user-data-dir=${data}`, "--use-mock-keychain"], { env, stdio: "ignore" });

const problems = [];
const notes = [];
const problem = (text) => { problems.push(text); console.log(`PROBLEM ${text}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
let shot = 0;
const picture = (name) => page.screenshot({ path: join(out, `${String(++shot).padStart(2, "0")}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`), timeout: 15_000 }).catch((e) => problem(`${name}: no picture (${e.message.split("\n")[0]})`));
/** The longest the page went without drawing a frame while `act` ran and for a second after it. */
const freeze = async (act) => {
  await page.evaluate(() => { const w = window; w.__worst = 0; let last = performance.now(); w.__on = true; const f = () => { const n = performance.now(); w.__worst = Math.max(w.__worst, n - last); last = n; if (w.__on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const started = Date.now();
  await act();
  const took = Date.now() - started;
  await wait(1000);
  const worst = await page.evaluate(() => { window.__on = false; return Math.round(window.__worst); });
  return { took, worst };
};
const step = async (name, act, { slow = 1500 } = {}) => {
  try {
    const { took, worst } = await freeze(act);
    notes.push(`${name}: ${took} ms, longest freeze ${worst} ms`);
    if (worst > slow) problem(`${name}: the window froze for ${worst} ms`);
  } catch (e) {
    problem(`${name}: ${e.message.split("\n")[0]}`);
  }
};
const go = (hash) => page.evaluate((h) => { location.hash = `#${h}`; }, hash);
/** Opens each menu button on the page in turn and closes it again. */
const menus = async (where) => {
  const buttons = page.locator('main button[aria-haspopup], main [role="combobox"], [data-settings] [role="combobox"]').or(page.locator('[role="combobox"]:visible'));
  const count = Math.min(await buttons.count(), 14);
  for (let i = 0; i < count; i++) {
    const b = buttons.nth(i);
    if (!(await b.isVisible().catch(() => false)) || !(await b.isEnabled().catch(() => false))) continue;
    const label = ((await b.getAttribute("aria-label")) ?? (await b.innerText().catch(() => "")) ?? "").trim().split("\n")[0].slice(0, 40) || `button ${i + 1}`;
    await step(`${where} > ${label}`, async () => {
      await b.scrollIntoViewIfNeeded({ timeout: 3000 });
      await b.click({ timeout: 4000 });
      await page.locator('[role="listbox"], [role="menu"], [role="dialog"]').first().waitFor({ state: "visible", timeout: 4000 });
    });
    await page.keyboard.press("Escape");
    await wait(250);
  }
};

try {
  let browser;
  for (let i = 0; i < 90 && !browser; i++) { await wait(1000); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined); }
  if (!browser) throw new Error("the app did not start");
  for (let i = 0; i < 60 && !page; i++) { page = browser.contexts()[0].pages().find((p) => /app\/(#|$)/.test(p.url())); if (!page) await wait(1000); }
  if (!page) throw new Error("the app has no window");
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => problem(`script error: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error") notes.push(`console: ${m.text().slice(0, 220)}`); });
  page.on("requestfailed", (r) => { if (!/127\.0\.0\.1|localhost/.test(r.url()) && r.failure()?.errorText !== "net::ERR_ABORTED") problem(`could not load ${r.url().slice(0, 140)}: ${r.failure()?.errorText}`); });
  page.on("request", (r) => { if (/caveman\.so/.test(r.url())) problem(`asked the old server: ${r.url().slice(0, 140)}`); });

  const agent = arg("expect-agent");
  // First run: wait for the look around to finish, switch the agent on, continue.
  const next = page.getByRole("button", { name: /^(continue|set up later)/i }).first();
  await step("First run looks around", () => page.waitForFunction(() => !/Looking around/.test(document.body.innerText) && /already have|Nothing to run on/.test(document.body.innerText), undefined, { timeout: 100_000 }));
  await picture("first run");
  if (agent && /Nothing to run on/.test(await page.evaluate(() => document.body.innerText))) problem(`the first run says there is nothing here, before ${agent} has answered`);
  if (agent) {
    const on = page.getByRole("switch", { name: new RegExp(agent, "i") }).first();
    await step(`${agent} is found and switches on`, async () => { await on.click({ timeout: 15_000 }); if ((await on.getAttribute("aria-checked")) !== "true") throw new Error("the switch stayed off"); });
  }
  await step("Continue", () => next.click());
  await wait(1500);
  const path = page.getByPlaceholder(/paste a path/i).first();
  await picture("add a project");
  if (does("chat")) {
    await step("Add a project by its path", async () => { await path.fill(join(temp, "project")); await wait(1200); await page.keyboard.press("Enter"); await path.waitFor({ state: "hidden", timeout: 15_000 }); });
    await step("Into the app", () => page.getByRole("button", { name: /show me around/i }).click({ timeout: 30_000 }));
  } else await step("Into the app", () => page.getByRole("button", { name: /skip for now/i }).click());
  await wait(2000);
  await picture("the app");
  // The tour, when it shows.
  for (let i = 0; i < 6; i++) {
    const tour = page.getByRole("button", { name: /^(skip|skip tour|got it|done|not now|close)$/i }).first();
    if (!(await tour.isVisible().catch(() => false))) break;
    await tour.click({ timeout: 2000 }).catch(() => {});
    await wait(400);
  }
  await page.keyboard.press("Escape");
  await wait(600);
  await picture("after first run");

  if (does("settings")) {
    await go("/settings/general");
    await wait(1000);
    const sections = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/settings/"]')].map((a) => a.getAttribute("href").replace(/^.*\/settings\//, "")))].filter((s) => /^[a-z-]+$/.test(s) && s !== "account"));
    notes.push(`Settings pages: ${sections.join(", ")}`);
    if (sections.length < 8) problem(`Settings lists only ${sections.length} pages`);
    for (const s of sections) {
      await step(`Settings ${s}`, async () => { await page.locator(`a[href$="/settings/${s}"]:visible`).first().click(); await wait(500); if (!(await page.evaluate(() => location.hash)).includes(s)) throw new Error(`it went to ${await page.evaluate(() => location.hash)}`); });
      const text = await page.evaluate(() => document.body.innerText);
      if (win) for (const line of text.split("\n")) if (/\bMacs?\b|macOS|Finder|\u2318|caveman/i.test(line) && !/runs on a Mac|on a Mac to let/.test(line)) problem(`Settings ${s} says "${line.slice(0, 110)}" on Windows`);
      await picture(`settings ${s}`);
      await menus(`Settings ${s}`);
    }
  }

  if (does("appearance")) {
    await go("/settings/appearance");
    await wait(1200);
    const radios = page.locator('[role="radio"]:visible');
    const total = await radios.count();
    notes.push(`Appearance has ${total} choices`);
    if (total < 20) problem(`Appearance shows only ${total} choices`);
    for (let i = 0; i < Math.min(total, 40); i++) {
      const r = radios.nth(i);
      const label = ((await r.getAttribute("aria-label")) ?? (await r.innerText().catch(() => "")) ?? "").trim().split("\n")[0].slice(0, 40);
      await step(`Appearance: pick ${label || i}`, async () => { await r.scrollIntoViewIfNeeded(); await r.click({ timeout: 4000 }); await wait(250); if ((await r.getAttribute("aria-checked")) !== "true") throw new Error("it did not become the pick"); });
      if (i % 6 === 0) await picture(`appearance ${label || i}`);
    }
    const all = page.getByRole("button", { name: /view all/i }).first();
    await step("Appearance: View all", async () => { await all.scrollIntoViewIfNeeded(); await all.click(); await wait(2000); });
    await picture("view all");
    await page.keyboard.press("Escape");
    await step("New chat on a wallpaper", async () => { await go("/new"); await wait(1500); });
    await picture("new chat on a wallpaper");
  }

  if (does("chat")) {
    await step("New chat", async () => { await go("/new"); await wait(1500); });
    const box = page.locator('[contenteditable="true"], textarea').first();
    const picker = page.getByRole("button", { name: /choose a model|model/i }).last();
    await step("The model picker", async () => { await picker.click(); await wait(2500); });
    await picture("model picker");
    if (agent) {
      const offered = await page.evaluate((a) => [...document.querySelectorAll('[role="dialog"], [role="listbox"], [role="menu"]')].some((n) => n.innerText.includes(a) || n.querySelector(`[aria-label*="${a}"]`)), agent);
      if (!offered) problem(`${agent} is installed but the model picker does not offer it`);
      else notes.push(`${agent} is offered`);
    }
    if (process.argv.includes("--send")) {
      await step("Pick a free model", async () => { await page.keyboard.type("big pickle", { delay: 20 }); await wait(1000); await page.locator('[role="option"], [role="menuitemradio"], [role="menuitem"]').filter({ hasText: /big pickle/i }).first().click({ timeout: 8000 }); });
      await page.keyboard.press("Escape");
      await wait(500);
      await step("Send a message", async () => { await box.click(); await page.keyboard.type("Reply with exactly the word FERRYDONE in lower case and nothing else.", { delay: 8 }); await picture("ready to send"); await page.keyboard.press("Enter"); });
      await step("The agent answers", () => page.waitForFunction(() => /ferrydone/.test(document.body.innerText), undefined, { timeout: 100_000 }), { slow: 3000 });
      await picture("answered");
    }
  }
  if (win) {
    // The first notification makes Electron add an "Electron" entry to the Start menu; the app takes it out again.
    const menu = join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs");
    const said = () => existsSync(join(data, "logs", "desktop.log")) && readFileSync(join(data, "logs", "desktop.log"), "utf8").includes("took Electron's own entry");
    await step("One Start menu entry after a notification", async () => {
      await page.evaluate(() => { new Notification("Ferryman", { body: "Your agent is done.", silent: true }); });
      for (let i = 0; i < 40 && !said(); i++) await wait(500);
      if (!said()) throw new Error("Electron's entry never came and went, so this proved nothing");
      await wait(3000);
      if (existsSync(join(menu, "Electron.lnk"))) throw new Error("the Start menu still has an Electron entry");
      if (!existsSync(join(menu, "Ferryman Code.lnk"))) throw new Error("Ferryman's own entry is gone");
    }, { slow: 25_000 });
  }
  await browser.close().catch(() => {});
} catch (e) {
  problem(e.message.split("\n")[0]);
} finally {
  if (win) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill();
}
const log = join(data, "logs", "desktop.log");
const lines = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => /ERROR|stalled|unresponsive|refresh failed|Uncaught/.test(l)).map((l) => l.slice(0, 220)) : ["no log"];
writeFileSync(join(out, "report.txt"), [`${problems.length} problems`, ...problems, "", "STEPS", ...notes, "", "APP LOG", ...lines].join("\n"));
console.log(`\n${problems.length} problems. ${notes.length} notes in ${join(out, "report.txt")}`);
process.exitCode = problems.length > 0 ? 1 : 0;
