// After a notification the Start menu must hold Ferryman's entry and not the "Electron" one that Electron adds
// (src/windowsShortcut.ts). Runs the installed app in the real user folder, because that is whose Start menu it is:
// for a throwaway computer only.
//   node scripts/windows-shortcut-check.mjs <Ferryman Code.exe> <folder of playwright-core>
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [exe, playwright] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(resolve(playwright));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const menu = join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs");
const entries = () => readdirSync(menu).filter((f) => /^(electron|ferryman code)\.lnk$/i.test(f)).join(", ");
const child = spawn(exe, [`--user-data-dir=${mkdtempSync(join(tmpdir(), "ferryman-shortcut-"))}`, "--remote-debugging-port=9333"], { stdio: "ignore" });
let failed;
try {
  let browser;
  for (let i = 0; i < 60 && !browser; i++) {
    await wait(1000);
    browser = await chromium.connectOverCDP("http://127.0.0.1:9333").catch(() => undefined);
  }
  if (!browser) throw new Error("the app did not open");
  await wait(8000);
  const page = browser.contexts().flatMap((c) => c.pages())[0];
  await page.evaluate(() => { new Notification("Ferryman", { body: "Your agent is done.", silent: true }); });
  let came = false;
  for (let i = 0; i < 80; i++) {
    const now = entries();
    if (/electron/i.test(now)) came = true;
    else if (came) break;
    await wait(250);
  }
  console.log(`Electron's entry came: ${came}; the Start menu now has: ${entries()}`);
  if (!came) throw new Error("Electron's entry never came, so this proved nothing");
  if (entries() !== "Ferryman Code.lnk") throw new Error("the Start menu should have Ferryman's entry alone");
} catch (error) {
  failed = error;
} finally {
  spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
}
if (failed) console.error(failed.message);
process.exit(failed ? 1 : 0);
