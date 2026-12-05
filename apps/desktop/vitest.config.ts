import { configDefaults, defineConfig } from "vitest/config";

// Relay: telemetry and update checks are switched off in this fork (packages/bug-report/src/crash.ts,
// src/updates/DesktopUpdates.ts), so their upstream suites, which test them switched on, are left out.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "test/telemetry.test.ts", "test/DesktopUpdates.test.ts"] },
});
