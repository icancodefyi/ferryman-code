// Relay: what a source file offers (its exported names) and what it imports, read with tree-sitter (WebAssembly, so
// there is nothing native to build or sign). The repo map (repoMap.ts) is made of these. A file that cannot be read
// gives nothing and never an error: a map with a gap is better than no map.
import { createRequire } from "node:module";
import { extname } from "node:path";
import type { Language, Node, Parser as ParserType } from "web-tree-sitter";

export type SourceLanguage = "typescript" | "tsx" | "javascript" | "python";

const EXTENSIONS: Readonly<Record<string, SourceLanguage>> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
};
const GRAMMAR: Readonly<Record<SourceLanguage, string>> = {
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  javascript: "tree-sitter-javascript.wasm",
  python: "tree-sitter-python.wasm",
};

export const languageOf = (path: string): SourceLanguage | undefined => EXTENSIONS[extname(path).toLowerCase()];

export interface FileSymbols {
  /** Exported (or, for Python, public) names; a class carries its first methods: `Guard(check,allow)`. */
  readonly names: ReadonlyArray<string>;
  /** The module specifiers it imports, as written. */
  readonly imports: ReadonlyArray<string>;
}
const NONE: FileSymbols = { names: [], imports: [] };

const MAX_METHODS = 6;
const MAX_NAMES = 40;

const require = createRequire(import.meta.url);
type WebTreeSitter = typeof import("web-tree-sitter");
let ready: Promise<{ Parser: WebTreeSitter["Parser"]; Language: WebTreeSitter["Language"] }> | undefined;
const languages = new Map<SourceLanguage, Promise<Language>>();
const parsers = new Map<SourceLanguage, ParserType>();

function engine() {
  ready ??= (async () => {
    const mod = require("web-tree-sitter") as WebTreeSitter;
    await mod.Parser.init();
    return { Parser: mod.Parser, Language: mod.Language };
  })();
  return ready;
}

async function parserFor(language: SourceLanguage): Promise<ParserType> {
  const existing = parsers.get(language);
  if (existing) return existing;
  const { Parser, Language } = await engine();
  let loading = languages.get(language);
  if (!loading) {
    loading = Language.load(require.resolve(`tree-sitter-wasms/out/${GRAMMAR[language]}`));
    languages.set(language, loading);
  }
  const parser = new Parser();
  parser.setLanguage(await loading);
  parsers.set(language, parser);
  return parser;
}

/** The named children of a node, without the gaps the parser can leave. */
const kids = (node: Node | null | undefined): Node[] => (node?.namedChildren ?? []).filter((child): child is Node => child !== null);
const unquote = (text: string) => text.replace(/^['"`]|['"`]$/gu, "");
const nameOf = (node: Node) => node.childForFieldName("name")?.text;

/** The names a class declaration offers: `Guard(check,allow)`. */
function classEntry(node: Node): string | undefined {
  const name = nameOf(node);
  if (name === undefined) return undefined;
  const methods = kids(node.childForFieldName("body"))
    .filter((member) => member.type === "method_definition" || member.type === "abstract_method_signature")
    .map((member) => nameOf(member))
    .filter((method): method is string => method !== undefined && method !== "constructor" && !method.startsWith("#"))
    .slice(0, MAX_METHODS);
  return methods.length > 0 ? `${name}(${methods.join(",")})` : name;
}

function scriptDeclaration(node: Node, names: string[]): void {
  switch (node.type) {
    case "function_declaration":
    case "generator_function_declaration":
    case "interface_declaration":
    case "type_alias_declaration":
    case "enum_declaration":
    case "function_signature":
      {
        const name = nameOf(node);
        if (name !== undefined) names.push(name);
      }
      return;
    case "class_declaration":
    case "abstract_class_declaration":
      {
        const entry = classEntry(node);
        if (entry !== undefined) names.push(entry);
      }
      return;
    case "lexical_declaration":
    case "variable_declaration":
      for (const declarator of kids(node)) {
        if (declarator.type !== "variable_declarator") continue;
        const name = nameOf(declarator);
        if (name !== undefined && /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name)) names.push(name);
      }
      return;
    default:
  }
}

function readScript(root: Node): FileSymbols {
  const names: string[] = [];
  const imports: string[] = [];
  for (const node of kids(root)) {
    if (node.type === "import_statement") {
      const source = node.childForFieldName("source");
      if (source) imports.push(unquote(source.text));
    } else if (node.type === "export_statement") {
      const source = node.childForFieldName("source");
      if (source) imports.push(unquote(source.text));
      const declaration = node.childForFieldName("declaration");
      if (declaration) scriptDeclaration(declaration, names);
      else if (node.text.startsWith("export default")) {
        const value = node.childForFieldName("value");
        if (value?.type === "identifier") names.push(value.text);
      }
    }
  }
  return { names: [...new Set(names)].slice(0, MAX_NAMES), imports };
}

function readPython(root: Node): FileSymbols {
  const names: string[] = [];
  const imports: string[] = [];
  const definition = (node: Node) => {
    const name = nameOf(node);
    if (name === undefined || name.startsWith("_")) return;
    if (node.type === "class_definition") {
      const methods = kids(node.childForFieldName("body"))
        .map((member) => (member.type === "decorated_definition" ? member.childForFieldName("definition") : member))
        .filter((member): member is Node => member !== null && member.type === "function_definition")
        .map((member) => nameOf(member))
        .filter((method): method is string => method !== undefined && !method.startsWith("_"))
        .slice(0, MAX_METHODS);
      names.push(methods.length > 0 ? `${name}(${methods.join(",")})` : name);
    } else names.push(name);
  };
  for (const node of kids(root)) {
    if (node.type === "import_statement") {
      for (const child of kids(node)) imports.push(child.type === "aliased_import" ? (child.childForFieldName("name")?.text ?? "") : child.text);
    } else if (node.type === "import_from_statement") {
      const module = node.childForFieldName("module_name");
      if (module) imports.push(module.text);
    } else if (node.type === "function_definition" || node.type === "class_definition") definition(node);
    else if (node.type === "decorated_definition") {
      const inner = node.childForFieldName("definition");
      if (inner) definition(inner);
    }
  }
  return { names: [...new Set(names)].slice(0, MAX_NAMES), imports: imports.filter((spec) => spec !== "") };
}

/** What `source` offers and imports. Nothing, never an error, when the language is unknown or the file cannot be parsed. */
export async function symbolsOf(language: SourceLanguage, source: string): Promise<FileSymbols> {
  try {
    const parser = await parserFor(language);
    const tree = parser.parse(source);
    if (tree === null) return NONE;
    try {
      return language === "python" ? readPython(tree.rootNode) : readScript(tree.rootNode);
    } finally {
      tree.delete();
    }
  } catch {
    return NONE;
  }
}
