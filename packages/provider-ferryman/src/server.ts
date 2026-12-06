// Ported from T3 Code (MIT), packages/provider-pi/src/server.ts @ ab3a3cd1 (adapted for the in-process Ferryman engine).
/**
 * The Ferryman engine's server entry: the driver the runtime registers, the
 * adapter driver for orchestration-v2, and the key store the Settings screen
 * writes through.
 *
 * @module provider-ferryman/server
 */
export { FerrymanDriver, type FerrymanDriverEnv } from "./server/driver.ts";
export {
  FERRYMAN_AUTO_MODEL,
  CREDITS_DEFAULT_MODEL,
  FERRYMAN_GATEWAY_URL,
  FERRYMAN_PROVIDER,
  FerrymanAdapterV2Driver,
  FerrymanProviderCapabilitiesV2,
  makeFerrymanAdapterV2,
  resolveFerrymanModel,
  type FerrymanAdapterV2DriverEnv,
} from "./server/adapter.ts";
export {
  ferrymanModels,
  ferrymanSecrets,
  readFerrymanKeys,
  setFerrymanKey,
  storedSignIns,
  type FerrymanCredential,
  type FerrymanKeyProvider,
  type FerrymanKeys,
} from "./server/credentials.ts";
export { CREDITS_GATEWAY_OVERRIDE, CREDITS_GATEWAY_URL, CREDITS_LIMIT_CODE, gatewayOf, HOSTED_GATEWAY_URL, parseCreditsModels, setCreditsModels } from "./server/credits.ts";
export { connectedModels, connectedSources, NOTHING_CONNECTED, type ConnectedKind, type ConnectedSource, type HarnessLogin } from "./server/connected.ts";
export { FerrymanKeyTester, classifyProviderError, testFerrymanCredential, type KeyTest } from "./server/keyTest.ts";
export { startProviderSignIn, type ProviderSignIn } from "./server/signIn.ts";
export {
  CREDITS_INFO,
  CUSTOM_PREFIX,
  FEATURED_PROVIDERS,
  LOCAL_PRESETS,
  MORE_PROVIDERS,
  isAddableProvider,
  listPriceUsd,
  isCustomProvider,
  KEY_SLOT,
  providerInfo,
  providerOrder,
  signInOf,
  slotProvider,
  type FerrymanProviderInfo,
} from "./server/providers.ts";
export { ferrymanSideText } from "./server/sideText.ts";
export { ferrymanHarnessRoot, ferrymanJournalRoot, ferrymanRunCarries, ferrymanSessionStartRoot, forgetFerrymanThreads, readFerrymanRun, writeFerrymanRun } from "./server/journal.ts";
export { loadFerrymanEngine } from "./server/engine.ts";
export { cheapFerrymanModel } from "./server/rewriter.ts";
export { FerrymanExecutionBackend, FerrymanToolsLauncher, FerrymanToolsStreamRef, type FerrymanToolsLaunch, type FerrymanToolsRun, type FerrymanToolsStream } from "./server/execution.ts";
export { ToolsEnv } from "./server/toolsEnv.ts";
export { FerrymanRuntimeToolsRef, type FerrymanDirectTool, type FerrymanRuntimeTools } from "./server/runtimeTools.ts";
export { makeFerrymanRewriter } from "./server/rewriter.ts";
