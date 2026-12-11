// The provider catalog, without the engine's agent runtime: the providers and model lists Settings > Models & keys shows,
// their keys, local servers, credits and key checks. Nothing here imports the @caveman-ai agent packages, so the runtime
// can use it on its own. The engine's agent code is imported only through "./server".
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
