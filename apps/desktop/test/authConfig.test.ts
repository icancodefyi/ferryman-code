import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authFile } from "../src/authConfig.ts";

describe("where the sign-in credentials are", () => {
  it("is the app's resources when packaged, and apps/desktop/auth.json in development", () => {
    expect(authFile(true, "/App/Resources", "/repo/apps/desktop/src")).toBe(join("/App/Resources", "auth.json"));
    expect(authFile(false, "/unused", "/repo/apps/desktop/src")).toBe(join("/repo/apps/desktop", "auth.json"));
  });
});
