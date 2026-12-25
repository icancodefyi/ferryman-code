// Walks the installed app's own window as a person would and says what is slow, broken or missing: every Settings page,
// every menu and picker on it, themes and wallpapers, a new chat and its model picker. It writes a picture of each step.
//   node scripts/ui-walk.mjs --app <executable> --out <folder> [--expect-agent OpenCode] --playwright <folder of playwright-core>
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
const env = { ...process.env, FERRYMAN_AUTH_FILE: join(temp, "auth.json"), HOME: temp, ...(win ? { USERPROFILE: temp } : {}) };
const port = 9388;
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
  page.on("requestfailed", (r) => { if (!/127\.0\.0\.1|localhost/.test(r.url())) problem(`could not load ${r.url().slice(0, 140)}: ${r.failure()?.errorText}`); });
  page.on("request", (r) => { if (/caveman\.so/.test(r.url())) problem(`asked the old server: ${r.url().slice(0, 140)}`); });

  await wait(15_000);
  await picture("first run");
  for (let i = 0; i < 5; i++) {
    const later = page.getByRole("button", { name: /set up later|skip|not now|continue|start|done|got it/i }).first();
    if (!(await later.isVisible().catch(() => false)) || !(await later.isEnabled().catch(() => false))) break;
    await later.click().catch(() => {});
    await wait(1200);
  }
  await picture("after first run");

  const sections = ["general", "appearance", "keyboard", "computer", "problem-reports", "usage", "connections", "secret-providers", "subagents", "memory", "import", "projects", "import-chats", "review", "archived"];
  for (const s of sections) {
    await step(`Settings ${s}`, async () => { await go(`/settings/${s}`); await wait(700); });
    notes.push(`  now at ${await page.evaluate(() => location.hash)}: ${(await page.locator("h1").first().innerText().catch(() => "no title")).slice(0, 40)}`);
    await picture(`settings ${s}`);
    await menus(`Settings ${s}`);
  }

  await go("/settings/appearance");
  await wait(1200);
  const radios = page.locator('[role="radio"]:visible');
  const total = await radios.count();
  notes.push(`Appearance has ${total} choices`);
  for (let i = 0; i < Math.min(total, 40); i++) {
    const r = radios.nth(i);
    const label = ((await r.getAttribute("aria-label")) ?? (await r.innerText().catch(() => "")) ?? "").trim().split("\n")[0].slice(0, 40);
    await step(`Appearance: pick ${label || i}`, async () => { await r.scrollIntoViewIfNeeded(); await r.click({ timeout: 4000 }); await wait(350); if ((await r.getAttribute("aria-checked")) !== "true") throw new Error("it did not become the pick"); });
    if (i % 6 === 0) await picture(`appearance ${label || i}`);
  }
  for (const name of [/browse|gallery|more wallpapers|all themes/i]) {
    const b = page.getByRole("button", { name }).first();
    if (await b.isVisible().catch(() => false)) { await step("Appearance: the gallery", async () => { await b.click(); await wait(2500); }); await picture("gallery"); await page.keyboard.press("Escape"); }
  }

  await step("New chat", async () => { await go("/new"); await wait(1500); });
  await picture("new chat");
  const box = page.locator('[contenteditable="true"], textarea').first();
  await step("Typing in the box", async () => { await box.click(); await page.keyboard.type("Say hello", { delay: 25 }); });
  const picker = page.getByRole("button", { name: /choose a model|free|medium|high|opus|sonnet|gpt|model/i }).last();
  await step("The model picker", async () => { await picker.click(); await wait(1500); });
  await picture("model picker");
  const agent = arg("expect-agent");
  if (agent) {
    const text = await page.evaluate(() => document.body.innerText);
    const listed = (await page.getByLabel(new RegExp(agent, "i")).count()) > 0 || new RegExp(agent, "i").test(text);
    if (!listed) problem(`${agent} is installed but the model picker does not offer it`);
    else notes.push(`${agent} is offered`);
  }
  await page.keyboard.press("Escape");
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
