// The address of the Better Auth server that signs people in to Ferryman Code (docs/login.md). It is kept in auth.json
// next to the app: `{ "url": "https://auth.example.com" }`, which the packaged app ships in its resources. Empty means no
// sign-in is asked for (a fork, a development build). FERRYMAN_AUTH_URL in the environment wins, for development.
import { readFileSync } from "node:fs";

/** The address in `file`, or undefined when it is missing, unreadable or empty. */
export function readAuthUrl(file: string): string | undefined {
  try {
    const url = (JSON.parse(readFileSync(file, "utf8")) as { url?: unknown }).url;
    return typeof url === "string" && url.trim() !== "" ? url.trim() : undefined;
  } catch {
    return undefined;
  }
}
