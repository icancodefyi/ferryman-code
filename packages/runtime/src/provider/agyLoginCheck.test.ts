import { expect, test } from "vitest";
import { loginFromReply } from "./agyLoginCheck.ts";

test("a session from agy means signed in; an auth error means signed out; other replies are unknown", () => {
  expect(loginFromReply('{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s1"}}', 2)).toBe("signed_in");
  expect(loginFromReply('{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"Authentication required"}}', 2)).toBe("signed_out");
  expect(loginFromReply('{"jsonrpc":"2.0","id":2,"error":{"code":-32603,"message":"internal"}}', 2)).toBe("unknown");
  expect(loginFromReply('{"jsonrpc":"2.0","id":1,"result":{}}', 2)).toBeUndefined();
  expect(loginFromReply("not json", 2)).toBeUndefined();
});
