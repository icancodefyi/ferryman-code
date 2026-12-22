// Ported from T3 Code (MIT), apps/server/src/provider/ModelManifest.ts @ ab3a3cd1.
/**
 * ModelManifest — remote provider-model metadata with a bundled offline
 * fallback.
 *
 * Provider catalogs, legacy classification and compatibility policies live in
 * `model-manifest.json`, which Ferryman Code owns. The bundled copy ships with
 * every release; the service refreshes it only from
 * `FERRYMAN_CODE_MODEL_MANIFEST_URL` when that is set. Preference order is
 * remote, then the last successful on-disk copy, then the bundle. A failed
 * fetch never fails a provider check.
 *
 * It also keeps models.dev (engine-core modelsDev.ts) current: the copy on
 * disk loads with the manifest. The layer checks it every 15 minutes and when
 * a window gains focus, whether or not a window is in focus; a changed copy
 * makes the provider registry probe again, so a maker's new release joins its
 * engine's catalog within a quarter of an hour of models.dev listing it
 * (ClaudeModelCatalog.ts).
 *
 * Providers with authoritative discovery can use only the classification
 * overlay. Providers with static catalogs can resolve presentation and
 * capabilities from `providers`, then decode their own allowlisted adapter
 * payload separately.
 */
import {
  ModelCapabilities,
  TrimmedNonEmptyString,
  type ProviderDriverKind,
} from "@ferryman/protocol";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientResponse } from "effect/http";

import { writeFileStringAtomically } from "@ferryman/shared/atomicWrite";
import { ServerConfig } from "../config.ts";
import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";
import { hasValidClaudeManifestAdapters } from "./ClaudeModelManifest.ts";
import bundledManifestJson from "./model-manifest.json" with { type: "json" };
import { ProviderCompatibilityPolicy } from "./providerCompatibility.ts";
import * as ModelCatalog from "@ferryman/engine-core/server/ModelCatalog";
import {
  loadModelsDevCache,
  MODELS_DEV_CHECK_EVERY_MS,
  refreshModelsDev,
} from "@ferryman/engine-core/server/modelsDev";

/**
 * Where a newer model manifest may be fetched from. Ferryman Code ships its
 * manifest in the build and fetches nothing unless this is set: upstream upstream
 * manifest describes T3's releases, not ours, and a closed app does not phone
 * a third party's repository.
 */
const modelManifestUrl = (): string | undefined =>
  process.env.FERRYMAN_CODE_MODEL_MANIFEST_URL?.trim() || undefined;

/** How long a fetched manifest stays fresh before the next probe re-fetches. */
const MANIFEST_TTL_MS = 60 * 60 * 1000;

/** Minimum gap between fetch attempts after a failure, so an offline server
 * does not pay a network timeout on every provider check. */
const MANIFEST_RETRY_MS = 5 * 60 * 1000;

const FETCH_TIMEOUT_MS = 10_000;

const ManifestModelStatus = Schema.Literals(["current", "legacy"]);

const ManifestModelProfile = Schema.Struct({
  capabilities: Schema.optional(ModelCapabilities),
  adapter: Schema.optional(Schema.Unknown),
});

const ManifestProviderModel = Schema.Struct({
  slug: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  shortName: Schema.optional(TrimmedNonEmptyString),
  subProvider: Schema.optional(TrimmedNonEmptyString),
  aliases: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  status: ManifestModelStatus,
  /** ISO date or timestamp of the model's public release, as published by its provider. */
  releasedAt: Schema.optional(Schema.String),
  profile: Schema.optional(TrimmedNonEmptyString),
  adapter: Schema.optional(Schema.Unknown),
});

const ManifestProviderCatalog = Schema.Struct({
  defaults: Schema.optional(
    Schema.Struct({
      chat: Schema.optional(TrimmedNonEmptyString),
    }),
  ),
  profiles: Schema.Record(Schema.String, ManifestModelProfile),
  models: Schema.Array(ManifestProviderModel),
});

/**
 * `version` gates breaking schema changes. Provider catalogs are additive so
 * clients that only understand `currentModels` keep accepting this v1 file.
 */
const ModelManifestEnvelopeSchema = Schema.Struct({
  version: Schema.Literal(1),
  /**
   * ISO date of the last edit. A release bundles its manifest, and a disk
   * cache of an older edit must not outrank it. Optional so older remote
   * files still decode; they count as older than any dated bundle.
   */
  updatedAt: Schema.optional(Schema.String),
  compatibility: Schema.optional(Schema.Array(ProviderCompatibilityPolicy)),
  currentModels: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  providers: Schema.optional(Schema.Record(Schema.String, ManifestProviderCatalog)),
});

const hasValidProviderCatalogReferences = (
  manifest: typeof ModelManifestEnvelopeSchema.Type,
): boolean =>
  Object.values(manifest.providers ?? {}).every((catalog) => {
    const slugs = new Set<string>();
    const modelsAreValid = catalog.models.every((model) => {
      if (slugs.has(model.slug)) return false;
      slugs.add(model.slug);
      return model.profile === undefined || catalog.profiles[model.profile] !== undefined;
    });
    return (
      modelsAreValid && (catalog.defaults?.chat === undefined || slugs.has(catalog.defaults.chat))
    );
  });

const ModelManifestSchema = ModelManifestEnvelopeSchema.pipe(
  Schema.check(
    Schema.makeFilter(hasValidProviderCatalogReferences, {
      expected: "unique model slugs and existing model and profile references",
    }),
    Schema.makeFilter(hasValidClaudeManifestAdapters, {
      expected: "valid Claude adapter metadata",
    }),
  ),
);
export type ModelManifestData = typeof ModelManifestSchema.Type;

const decodeManifest = Schema.decodeUnknownEffect(ModelManifestSchema);

export const BUNDLED_MODEL_MANIFEST: ModelManifestData =
  Schema.decodeUnknownSync(ModelManifestSchema)(bundledManifestJson);

/** Epoch millis of the manifest's `updatedAt`, or 0 when absent or unparsable. */
function manifestUpdatedAtMs(manifest: ModelManifestData): number {
  if (manifest.updatedAt === undefined) return 0;
  const parsed = Date.parse(manifest.updatedAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * A driver's catalog entry as provider packages see it, or `null` when the
 * manifest has none or its references are invalid.
 */
export function resolveProviderCatalog(
  manifest: ModelManifestData,
  driverKind: ProviderDriverKind,
  nowMs = DateTime.toEpochMillis(DateTime.nowUnsafe()),
): ModelCatalog.ProviderCatalog | null {
  const catalog = manifest.providers?.[driverKind];
  if (!catalog) return null;

  const seen = new Set<string>();
  const models: Array<ModelCatalog.ProviderCatalogModel> = [];
  for (const entry of catalog.models) {
    if (seen.has(entry.slug)) return null;
    seen.add(entry.slug);

    const profile = entry.profile ? catalog.profiles[entry.profile] : undefined;
    if (entry.profile && !profile) return null;

    const releasedAtMs = entry.releasedAt === undefined ? NaN : Date.parse(entry.releasedAt);
    const showNewBadge =
      entry.status === "current" &&
      nowMs >= releasedAtMs &&
      nowMs - releasedAtMs < ModelCatalog.NEW_BADGE_MS;

    models.push({
      slug: entry.slug,
      name: entry.name,
      ...(entry.shortName ? { shortName: entry.shortName } : {}),
      ...(entry.subProvider ? { subProvider: entry.subProvider } : {}),
      ...(entry.aliases ? { aliases: entry.aliases } : {}),
      ...(showNewBadge ? { badge: "new" as const } : {}),
      status: entry.status,
      capabilities: profile?.capabilities ?? null,
      adapter: entry.adapter,
      profileAdapter: profile?.adapter,
    });
  }

  if (catalog.defaults?.chat !== undefined && !seen.has(catalog.defaults.chat)) return null;

  return { models, defaultChatModel: catalog.defaults?.chat };
}

/** On-disk shape of the last successfully fetched manifest. */
const ManifestCacheFile = Schema.Struct({
  fetchedAtMs: Schema.Number,
  manifest: ModelManifestSchema,
});
const decodeManifestCache = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    ManifestCacheFile as unknown as Schema.Codec<typeof ManifestCacheFile.Type>,
  ),
);
/** Exported for tests that seed the disk cache. */
export const encodeManifestCache = Schema.encodeEffect(
  Schema.fromJsonString(
    ManifestCacheFile as unknown as Schema.Codec<typeof ManifestCacheFile.Type>,
  ),
);

export class ModelManifest extends Context.Service<
  ModelManifest,
  {
    /** Manifest already in memory (disk cache or bundle); never fetches.
     * Snapshot classification reads this, so it never waits on the network. */
    readonly current: Effect.Effect<ModelManifestData>;
    /** Manifest after a TTL-gated remote refresh; never fails. */
    readonly refresh: Effect.Effect<ModelManifestData>;
    /** Explicit refresh bypasses freshness and retry timers, retaining last-good data. */
    readonly forceRefresh: Effect.Effect<ModelManifestData>;
    /** Forks `refresh` into the service's own scope. Drivers call this from
     * provider checks: the fetch is process-shared state, so it must survive
     * the teardown of whichever instance happened to trigger it. */
    readonly refreshInBackground: Effect.Effect<void>;
    /** models.dev alone, on its own 15-minute clock (no-op while fresh or with update checks off). */
    readonly refreshModelsDev: Effect.Effect<void>;
    /**
     * Subscribes to "models.dev facts were replaced". The provider registry uses it to probe again,
     * so a new model reaches the picker at once. Subscribe before the first refresh you need to see.
     */
    readonly modelsDevReplaced: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>;
  }
>()("t3/provider/ModelManifest") {}

/** Constant service backing the bundled-data test layer. */
const BundledOnlyModelManifest: ModelManifest["Service"] = {
  current: Effect.succeed(BUNDLED_MODEL_MANIFEST),
  refresh: Effect.succeed(BUNDLED_MODEL_MANIFEST),
  forceRefresh: Effect.succeed(BUNDLED_MODEL_MANIFEST),
  refreshInBackground: Effect.void,
  refreshModelsDev: Effect.void,
  // Nothing is replaced in the bundled-only layer, so the subscription never receives anything.
  modelsDevReplaced: Effect.flatMap(PubSub.unbounded<void>(), PubSub.subscribe),
};

const layerBundledOnly = Layer.succeed(ModelManifest, BundledOnlyModelManifest);

export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const httpClient = yield* HttpClient.HttpClient;
  const serviceScope = yield* Effect.scope;

  const cachePath = path.join(config.stateDir, "model-manifest.json");
  let manifest = BUNDLED_MODEL_MANIFEST;
  let fetchedAtMs: number | null = null;
  let lastAttemptMs: number | null = null;
  const refreshSemaphore = yield* Semaphore.make(1);

  // `Effect.cached` makes concurrent first readers await the same disk load
  // rather than racing a "loaded" flag. Only `refreshed` takes the fetch
  // semaphore; `current` must never wait behind an in-flight network refresh.
  const ensureDiskCacheLoaded = yield* Effect.cached(
    Effect.gen(function* () {
      yield* Effect.promise(() => loadModelsDevCache(config.stateDir));
      const fromDisk = yield* fileSystem.readFileString(cachePath).pipe(
        Effect.flatMap((raw) => decodeManifestCache(raw)),
        Effect.catchCause(() => Effect.succeed(null)),
      );
      if (fromDisk === null) return;
      // The disk copy is the last-seen remote manifest, so it outranks the
      // bundle even when stale, unless the bundle's own edit date is newer
      // than the cached manifest's. Then the release carries data the cache
      // has not seen and the cache is dropped so the next refresh replaces
      // it. Comparing edit dates, not fetch time, keeps this independent of
      // when the cache was written relative to the release.
      if (manifestUpdatedAtMs(BUNDLED_MODEL_MANIFEST) > manifestUpdatedAtMs(fromDisk.manifest)) {
        return;
      }
      manifest = fromDisk.manifest;
      fetchedAtMs = fromDisk.fetchedAtMs;
    }),
  );

  const refresh = Effect.fn("ModelManifest.refresh")(function* (force = false) {
    yield* ensureDiskCacheLoaded;
    const now = yield* Clock.currentTimeMillis;
    // A timestamp in the future means the wall clock moved backwards (the
    // disk cache crosses restarts, so monotonic time cannot cover it). Treat
    // it as expired: the refetch rewrites both timestamps and self-heals.
    const isWithin = (sinceMs: number | null, windowMs: number) =>
      sinceMs !== null && now >= sinceMs && now - sinceMs < windowMs;
    if (!force && isWithin(fetchedAtMs, MANIFEST_TTL_MS)) return manifest;
    if (!force && isWithin(lastAttemptMs, MANIFEST_RETRY_MS)) return manifest;

    // The same switch that gates provider CLI update checks. It stops network
    // fetches only: a manifest already cached on disk from an earlier fetch
    // stays in effect, since the setting is about phoning home, not about
    // discarding data the server already holds.
    const settings = yield* settingsService.getSettings.pipe(
      Effect.catchCause(() => Effect.succeed(null)),
    );
    if (settings !== null && !settings.enableProviderUpdateChecks) return manifest;
    const manifestUrl = modelManifestUrl();
    if (manifestUrl === undefined) return manifest;

    lastAttemptMs = now;
    const fetched = yield* httpClient.get(manifestUrl).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.flatMap((json) => decodeManifest(json)),
      Effect.timeout(FETCH_TIMEOUT_MS),
      Effect.catchCause(() => Effect.succeed(null)),
    );
    // A CDN can still serve an earlier edit after a release. Apply the same
    // freshness rule as the disk cache so it cannot undo bundled version gates.
    if (fetched === null || manifestUpdatedAtMs(fetched) < manifestUpdatedAtMs(manifest)) {
      return manifest;
    }

    manifest = fetched;
    fetchedAtMs = now;
    yield* encodeManifestCache({ fetchedAtMs: now, manifest: fetched }).pipe(
      Effect.flatMap((contents) => writeFileStringAtomically({ filePath: cachePath, contents })),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.ignoreCause,
    );
    return manifest;
  });

  const guardedRefresh = refreshSemaphore.withPermits(1)(refresh());

  // models.dev keeps its own clock (every 15 minutes, with its ETag) and the
  // same switch as the manifest: update checks off fetches nothing. A copy
  // that changed is announced, so the registry probes again and the picker
  // shows the new model at once.
  const modelsDevReplacedPubSub = yield* Effect.acquireRelease(
    PubSub.unbounded<void>(),
    PubSub.shutdown,
  );
  const refreshModelsDevService = Effect.gen(function* () {
    yield* ensureDiskCacheLoaded;
    const settings = yield* settingsService.getSettings.pipe(
      Effect.catchCause(() => Effect.succeed(null)),
    );
    // The Effect clock, so tests can run the 15-minute schedule on a TestClock.
    const now = yield* Clock.currentTimeMillis;
    const replaced = yield* Effect.promise(() =>
      refreshModelsDev({
        stateDir: config.stateDir,
        allowNetwork: settings === null || settings.enableProviderUpdateChecks,
        now,
      }),
    );
    if (replaced) yield* PubSub.publish(modelsDevReplacedPubSub, undefined);
  });

  return ModelManifest.of({
    current: ensureDiskCacheLoaded.pipe(Effect.map(() => manifest)),
    refresh: guardedRefresh,
    forceRefresh: refreshSemaphore.withPermits(1)(refresh(true)),
    refreshInBackground: Effect.forkIn(
      Effect.all([guardedRefresh, refreshModelsDevService], {
        concurrency: "unbounded",
        discard: true,
      }),
      serviceScope,
    ).pipe(Effect.asVoid),
    refreshModelsDev: refreshModelsDevService,
    modelsDevReplaced: PubSub.subscribe(modelsDevReplacedPubSub),
  });
});

/**
 * The live service. Besides the shared service it keeps models.dev current with no window in focus: a check every
 * 15 minutes, and another whenever a client window gains focus (a copy older than 15 minutes is fetched at once;
 * a fresh one costs nothing).
 */
export const layer = Layer.effect(
  ModelManifest,
  Effect.gen(function* () {
    const service = yield* make;
    const backgroundPolicy = yield* BackgroundPolicy.BackgroundPolicy;

    // Keeps running for the life of the runtime. A failed check is logged and the next one runs on time.
    yield* Effect.forever(
      service.refreshModelsDev.pipe(
        Effect.ignoreCause({ log: true }),
        Effect.andThen(Effect.sleep(MODELS_DEV_CHECK_EVERY_MS)),
      ),
    ).pipe(Effect.forkScoped);

    // A window that gains focus checks now, instead of waiting for the next 15-minute tick.
    const { latest, changes } = yield* backgroundPolicy.subscribe;
    const lastFocused = yield* Ref.make(latest.leases.some((lease) => lease.focused));
    yield* Stream.runForEach(changes, (snapshot) => {
      const focused = snapshot.leases.some((lease) => lease.focused);
      return Ref.getAndSet(lastFocused, focused).pipe(
        Effect.flatMap((wasFocused) =>
          focused && !wasFocused ? service.refreshModelsDev : Effect.void,
        ),
      );
    }).pipe(Effect.ignoreCause({ log: true }), Effect.forkScoped);

    return service;
  }),
);

/** Bundled data only, with the provider catalog port drivers read; for tests. */
export const layerTest = Layer.suspend(() =>
  layerModelCatalog.pipe(Layer.provideMerge(layerBundledOnly)),
);

/** Exposes the manifest to provider packages as their per-driver catalogs. */
export const layerModelCatalog = Layer.effect(
  ModelCatalog.ModelCatalog,
  Effect.gen(function* () {
    const manifest = yield* ModelManifest;
    return ModelCatalog.ModelCatalog.of({
      current: Effect.fn("ModelCatalog.current")(function* (driverKind: ProviderDriverKind) {
        const data = yield* manifest.current;
        const nowMs = yield* Clock.currentTimeMillis;
        return resolveProviderCatalog(data, driverKind, nowMs) ?? undefined;
      }),
      bundled: (driverKind) =>
        resolveProviderCatalog(BUNDLED_MODEL_MANIFEST, driverKind) ?? undefined,
      refreshInBackground: manifest.refreshInBackground,
    });
  }),
);
