import { expect, test } from "vitest";
import { routeFromDeepLink } from "../src/links.ts";

test("a relay-code:// link becomes the client's hash route", () => {
  expect(routeFromDeepLink("relay-code://w/0b8f2c1e")).toBe("/w/0b8f2c1e");
  expect(routeFromDeepLink("relay-code://settings/general")).toBe("/settings/general");
  expect(routeFromDeepLink("relay-code://chief")).toBe("/chief");
  expect(routeFromDeepLink("relay-code://app/#/memory")).toBe("/memory");
  expect(routeFromDeepLink("relay-code://app/")).toBe("/");
});

test("anything else is not a link to the app", () => {
  for (const raw of ["https://caveman.so/w/1", "javascript:alert(1)", "caveman://w/1", "not a url", ""]) expect(routeFromDeepLink(raw)).toBeNull();
});
