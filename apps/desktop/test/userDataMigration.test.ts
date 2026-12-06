import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { migrateUserData } from "../src/userDataMigration.ts";

let appData: string;
beforeEach(() => {
  appData = mkdtempSync(join(tmpdir(), "ferryman-appdata-"));
});
afterEach(() => {
  rmSync(appData, { recursive: true, force: true });
});
const folder = (name: string, file = "chat.db", text = name) => {
  mkdirSync(join(appData, name, "runtime"), { recursive: true });
  writeFileSync(join(appData, name, "runtime", file), text);
};

test("a former data folder is moved to the new name, contents intact", () => {
  folder("Relay (Dev)", "chat.db", "your chats");
  expect(migrateUserData(appData, "Ferryman Code (Dev)")).toBe("Relay (Dev)");
  expect(existsSync(join(appData, "Relay (Dev)"))).toBe(false);
  expect(readFileSync(join(appData, "Ferryman Code (Dev)", "runtime", "chat.db"), "utf8")).toBe("your chats");
});

test("a folder under the new name is never touched or replaced", () => {
  folder("Relay (Dev)", "chat.db", "old");
  folder("Ferryman Code (Dev)", "chat.db", "new");
  expect(migrateUserData(appData, "Ferryman Code (Dev)")).toBeNull();
  expect(readFileSync(join(appData, "Ferryman Code (Dev)", "runtime", "chat.db"), "utf8")).toBe("new");
  expect(existsSync(join(appData, "Relay (Dev)"))).toBe(true);
});

test("with nothing to move, nothing happens, and the folders of other apps are left alone", () => {
  folder("Caveman Code", "x", "not ours");
  expect(migrateUserData(appData, "Ferryman Code (Dev)")).toBeNull();
  expect(existsSync(join(appData, "Ferryman Code (Dev)"))).toBe(false);
  expect(existsSync(join(appData, "Caveman Code"))).toBe(true);
});

test("running it twice moves it once", () => {
  folder("Relay (Dev)");
  expect(migrateUserData(appData, "Ferryman Code (Dev)")).toBe("Relay (Dev)");
  expect(migrateUserData(appData, "Ferryman Code (Dev)")).toBeNull();
});
