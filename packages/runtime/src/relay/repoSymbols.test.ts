import { expect, test } from "vitest";
import { languageOf, symbolsOf } from "./repoSymbols.ts";

test("languages are told from the file name", () => {
  expect(["a.ts", "a.tsx", "a.mjs", "a.py", "a.md", "Makefile"].map(languageOf)).toEqual(["typescript", "tsx", "javascript", "python", undefined, undefined]);
});

test("TypeScript: exported functions, classes with methods, types, consts and imports; what is not exported is left out", async () => {
  const found = await symbolsOf(
    "typescript",
    [
      'import { a } from "./a";',
      'export { b } from "./b";',
      "export function login(u: string): boolean { return true }",
      "export class Guard { constructor() {} check() {} allow() {} }",
      "export const route = (x: number) => x, other = 1;",
      "export interface Opts { x: number }",
      "export type Id = string;",
      "export enum Mode { A }",
      "function internal() {}",
      "class Hidden {}",
      "export default function main() {}",
    ].join("\n"),
  );
  expect(found.names).toEqual(["login", "Guard(check,allow)", "route", "other", "Opts", "Id", "Mode", "main"]);
  expect(found.imports).toEqual(["./a", "./b"]);
});

test("TSX and JavaScript read the same way", async () => {
  expect((await symbolsOf("tsx", "export function App() { return <div /> }")).names).toEqual(["App"]);
  expect((await symbolsOf("javascript", 'import x from "./x.js";\nexport const y = 1;')).imports).toEqual(["./x.js"]);
});

test("Python: public functions and classes with methods, and imports; private names are left out", async () => {
  const found = await symbolsOf(
    "python",
    ["import os", "import numpy as np", "from .util import helper", "def run(x):", "    pass", "def _private(): pass", "class Svc:", "    def go(self): pass", "    def _hide(self): pass", "@dec", "def decorated(): pass"].join("\n"),
  );
  expect(found.names).toEqual(["run", "Svc(go)", "decorated"]);
  expect(found.imports).toEqual(["os", "numpy", ".util"]);
});

test("a file that is not valid code still gives something sensible, and never throws", async () => {
  await expect(symbolsOf("typescript", "export function (((( {{{")).resolves.toBeDefined();
  expect(await symbolsOf("typescript", "")).toEqual({ names: [], imports: [] });
});
