import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";

/** Kind label of an exported symbol. */
function kindOf(symbol: ts.Symbol): string {
  const f = symbol.flags;
  if (f & ts.SymbolFlags.Class) return "class";
  if (f & ts.SymbolFlags.Function) return "function";
  if (f & ts.SymbolFlags.Interface) return "interface";
  if (f & ts.SymbolFlags.TypeAlias) return "type";
  if (f & ts.SymbolFlags.Enum) return "enum";
  if (f & (ts.SymbolFlags.Namespace | ts.SymbolFlags.ValueModule)) return "namespace";
  if (f & ts.SymbolFlags.Variable) return "const";
  return "other";
}

const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Produce a stable, reviewable snapshot of a package's public API (names, kinds, signatures). */
export function apiReport(root: string, packageDir: string): string {
  const entry = resolve(root, packageDir, "src", "index.ts");
  const configPath = resolve(root, packageDir, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath));
  const program = ts.createProgram([entry], { ...parsed.options, noEmit: true });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const moduleSymbol = source ? checker.getSymbolAtLocation(source) : undefined;
  if (!moduleSymbol) throw new Error(`Cannot read exports of ${entry}`);
  const lines: string[] = [];
  for (const exp of checker.getExportsOfModule(moduleSymbol)) {
    const symbol = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
    const kind = kindOf(symbol);
    let detail = "";
    const decl = symbol.valueDeclaration ?? symbol.declarations?.[0];
    if (decl && (kind === "function" || kind === "const")) {
      detail = ` :: ${collapse(checker.typeToString(checker.getTypeOfSymbolAtLocation(symbol, decl), undefined, ts.TypeFormatFlags.NoTruncation))}`;
    } else if (kind === "interface" || kind === "class") {
      const members = [...(symbol.members?.keys() ?? [])]
        .map(String)
        .filter((m) => !m.startsWith("__"))
        .sort();
      detail = ` { ${members.join(", ")} }`;
    }
    lines.push(`${kind} ${exp.name}${detail}`);
  }
  return `${lines.sort().join("\n")}\n`;
}

/** Compare (or update) the committed snapshot `etc/api/<name>.api.txt`. Returns an error message or null. */
export function checkApiReport(root: string, packageDir: string, update: boolean): string | null {
  const name = packageDir.split("/").pop() ?? packageDir;
  const file = join(root, "etc", "api", `${name}.api.txt`);
  const current = apiReport(root, packageDir);
  if (update || !existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, current);
    return null;
  }
  const committed = readFileSync(file, "utf8");
  if (committed === current) return null;
  const a = new Set(committed.split("\n"));
  const b = new Set(current.split("\n"));
  const removed = [...a].filter((l) => !b.has(l)).slice(0, 8);
  const added = [...b].filter((l) => !a.has(l)).slice(0, 8);
  return `Public API of ${name} changed (run \`npm run verify -- --update\` and add a changeset):\n${removed.map((l) => `  - ${l}`).join("\n")}\n${added.map((l) => `  + ${l}`).join("\n")}`;
}
