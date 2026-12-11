// A Ferryman engine turn over the Session Protocol emits one usage event with
// its tokens and the engine's measured list price, and spend.summary counts it
// under the Ferryman engine. The engine is real; only its model is scripted (no
// network, no paid call).
import * as fs from "node:fs";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as IdAllocator from "@ferryman/engine-core/server/IdAllocator";
import * as TestProviderHost from "@ferryman/engine-testing/TestProviderHost";
import { ProviderInstanceId } from "@ferryman/protocol";
import { FERRYMAN_PROVIDER } from "@ferryman/provider-ferryman/catalog";
import { FerrymanAdapterV2Driver, makeFerrymanAdapterV2 } from "@ferryman/provider-ferryman/server";
import { fauxModel, scriptedStream } from "@ferryman/provider-ferryman/testing";
import { connect, type SessionEvent } from "@ferryman/session-protocol";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { afterAll, beforeAll, expect, test } from "vitest";

import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import { makeConfig, makeRepo, startRuntime, tempRoot, until } from "./testHarness.ts";

let runtime: Awaited<ReturnType<typeof startRuntime>>;
let client: ReturnType<typeof connect>;
let root: string;

beforeAll(async () => {
  root = tempRoot("sp-ferryman-spend-");
  const host = TestProviderHost.layer().pipe(Layer.provide(NodeServices.layer));
  const scripted: typeof FerrymanAdapterV2Driver = {
    ...FerrymanAdapterV2Driver,
    create: (input) =>
      makeFerrymanAdapterV2({
        instanceId: input.instanceId,
        settings: { ...input.config, enabled: input.enabled },
        engine: {
          streamFn: scriptedStream([{ text: "Ferryman done.", usage: { input: 100, output: 20, cacheRead: 30, cacheWrite: 10 } }]),
          model: fauxModel({ priced: true }),
        },
      }).pipe(Effect.orDie),
  };
  const registry = ProviderAdapterRegistry.layerFromDrivers({
    drivers: [scripted],
    configMap: { [ProviderInstanceId.make("ferryman")]: { driver: FERRYMAN_PROVIDER, config: { optimization: "off" } } },
  }).pipe(Layer.provide(Layer.mergeAll(host, IdAllocator.layer, NodeServices.layer)), Layer.orDie);
  runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, { provide: host, registry });
  client = connect(runtime.url, runtime.token);
});
afterAll(async () => {
  client.close();
  await runtime.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("a finished Ferryman turn emits one priced usage event and spend.summary counts it under the Ferryman engine", async () => {
  await client.call("engine.account.add", { request_id: "k1", engine: "ferryman", provider: "anthropic", key: ("sk-" + "ant-ferryman-spend-test-0123456789") });
  const repo = makeRepo(root, { "README.md": "hi\n" });
  const w = await client.call("workspace.create", {
    request_id: "w1",
    repo: { path: repo },
    title: "ferryman spend",
    engine: "ferryman",
    options: { model: "anthropic/claude-haiku-4-5" },
    task: { text: "say done" },
  });
  const events: Array<SessionEvent> = [];
  await client.attach(w.session_id, 0, (e) => events.push(e));
  await until(() => events.some((e) => e.type === "turn.done"), 30_000);
  expect(events.flatMap((e) => (e.type === "message.done" && e.payload.role === "assistant" ? [e.payload.text] : []))).toEqual(["Ferryman done."]);
  await until(() => events.some((e) => e.type === "usage"), 5_000);

  const usage = events.filter((e) => e.type === "usage");
  expect(usage).toHaveLength(1);
  const payload = usage[0]!.payload;
  // Input is reported apart from cache reads and writes.
  expect(payload).toMatchObject({ engine: "ferryman", input_tokens: 100, output_tokens: 20, cache_read_tokens: 30, cache_write_tokens: 10 });
  expect(payload.cost?.basis).toBe("list_price");
  expect(payload.cost?.usd).toBeGreaterThan(0);

  const byEngine = await client.call("spend.summary", { group_by: "engine" });
  expect(byEngine.rows.find((r) => r.key === "ferryman")).toMatchObject({
    input_tokens: 100,
    output_tokens: 20,
    measured_usd: payload.cost!.usd,
    basis: "list_price",
  });
});
