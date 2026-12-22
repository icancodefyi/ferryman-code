import { configDefaults, defineConfig } from "vitest/config";

// Ferryman: telemetry is switched off in this fork (packages/bug-report/src/crash.ts), so its upstream suite, which
// tests it switched on, is left out. Update checks are on (src/updates/DesktopUpdates.ts, the Ferryman feed), so
// their suite runs.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "test/telemetry.test.ts"] },
});
