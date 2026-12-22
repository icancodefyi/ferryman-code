import { expect, test } from "vitest";
import { routeFromDeepLink } from "../src/links.ts";

test("a ferryman-code:// link becomes the client's hash route", () => {
  expect(routeFromDeepLink("ferryman-code://w/0b8f2c1e")).toBe("/w/0b8f2c1e");
  expect(routeFromDeepLink("ferryman-code://settings/general")).toBe("/settings/general");
  expect(routeFromDeepLink("ferryman-code://chief")).toBe("/new");
  expect(routeFromDeepLink("ferryman-code://app/#/memory")).toBe("/memory");
  expect(routeFromDeepLink("ferryman-code://app/")).toBe("/");
});

test("anything else is not a link to the app", () => {
  for (const raw of ["https://tryferryman.com/w/1", "javascript:alert(1)", "ferryman://w/1", "not a url", ""]) expect(routeFromDeepLink(raw)).toBeNull();
});
