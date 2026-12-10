import { expect, test } from "vitest";
import { inAppPath } from "./notifications-model.ts";

const projects = [
  { id: "p-ferryman", repository: { host: "github.com", full_name: "icancodefyi/ferryman-code" } },
  { id: "p-local", repository: undefined },
];

test("a pull request of one of the person's projects opens in Review", () => {
  expect(inAppPath({ type: "PullRequest", url: "https://github.com/icancodefyi/ferryman-code/pull/12" }, projects)).toBe("/review/p-ferryman/12");
});

test("a project's repository is matched without regard to case", () => {
  expect(inAppPath({ type: "PullRequest", url: "https://github.com/iCanCodefyi/Ferryman-Code/pull/3" }, projects)).toBe("/review/p-ferryman/3");
});

test("a pull request in a repository that is not a project stays on GitHub", () => {
  expect(inAppPath({ type: "PullRequest", url: "https://github.com/mozarkai/optics-framework/pull/1653" }, projects)).toBeNull();
});

test("issues, CI runs and releases stay on GitHub, even in a project's repository", () => {
  expect(inAppPath({ type: "Issue", url: "https://github.com/icancodefyi/ferryman-code/issues/7" }, projects)).toBeNull();
  expect(inAppPath({ type: "CheckSuite", url: "https://github.com/icancodefyi/ferryman-code" }, projects)).toBeNull();
  expect(inAppPath({ type: "Release", url: "https://github.com/icancodefyi/ferryman-code" }, projects)).toBeNull();
});

test("with no projects, nothing opens in the app", () => {
  expect(inAppPath({ type: "PullRequest", url: "https://github.com/icancodefyi/ferryman-code/pull/12" }, [])).toBeNull();
});
