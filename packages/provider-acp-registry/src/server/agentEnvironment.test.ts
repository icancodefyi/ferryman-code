import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@ferryman/shared/HostProcess";
import * as TestProviderHost from "@ferryman/engine-testing/TestProviderHost";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { acpAgentEnvironment } from "./agentEnvironment.ts";

// What the runtime itself runs with: its own variables and secrets, plus the ordinary ones a CLI would also see.
const RUNTIME_ENV: NodeJS.ProcessEnv = {
  PATH: "/usr/local/bin:/usr/bin",
  HOME: "/Users/someone",
  USER: "someone",
  LANG: "en_US.UTF-8",
  XDG_CONFIG_HOME: "/Users/someone/.config",
  FERRYMAN_CODE_AUTH_TOKEN: "runtime-secret",
  FERRYMAN_RUNTIME_PORT: "1234",
};

const layer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  TestProviderHost.layer().pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  Layer.succeed(HostProcess.Environment, RUNTIME_ENV),
);

describe("acpAgentEnvironment", () => {
  it.effect("gives a downloaded agent a home of its own and none of the person's variables", () =>
    Effect.gen(function* () {
      const env = yield* acpAgentEnvironment("registry-agent", undefined);
      expect(env.HOME).not.toBe("/Users/someone");
      expect(env.HOME).toContain("acp-homes");
      expect(env.USER).toBeUndefined();
      expect(env.XDG_CONFIG_HOME).not.toBe("/Users/someone/.config");
      expect(env.FERRYMAN_CODE_AUTH_TOKEN).toBeUndefined();
      expect(env.PATH).toBe(RUNTIME_ENV.PATH);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("lets an agent the person signed in to themselves find its own login, but never the runtime's variables", () =>
    Effect.gen(function* () {
      const env = yield* acpAgentEnvironment("cline", undefined, true);
      // Like a CLI run by hand: the person's home and ordinary variables are kept.
      expect(env.HOME).toBe("/Users/someone");
      expect(env.USER).toBe("someone");
      expect(env.XDG_CONFIG_HOME).toBe("/Users/someone/.config");
      expect(env.PATH).toBe(RUNTIME_ENV.PATH);
      // The runtime's own configuration and tokens never reach a third-party process.
      expect(env.FERRYMAN_CODE_AUTH_TOKEN).toBeUndefined();
      expect(env.FERRYMAN_RUNTIME_PORT).toBeUndefined();
    }).pipe(Effect.provide(layer)),
  );

  it.effect("puts the folder of an agent's own executable first in PATH, so a script that needs `node` finds it", () =>
    Effect.gen(function* () {
      const env = yield* acpAgentEnvironment("cline", undefined, true, "/Users/someone/.nvm/versions/node/v26/bin/cline");
      expect(env.PATH).toBe(`/Users/someone/.nvm/versions/node/v26/bin:${RUNTIME_ENV.PATH}`);
      // A bare command name has no folder to add.
      expect((yield* acpAgentEnvironment("cline", undefined, true, "cline")).PATH).toBe(RUNTIME_ENV.PATH);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("still applies the variables set on the instance, for an agent with its own login too", () =>
    Effect.gen(function* () {
      const env = yield* acpAgentEnvironment("cline", [{ name: "CLINE_DIR", value: "/elsewhere", sensitive: false }], true);
      expect(env.CLINE_DIR).toBe("/elsewhere");
      expect(env.HOME).toBe("/Users/someone");
    }).pipe(Effect.provide(layer)),
  );
});
