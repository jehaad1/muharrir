// Type-checks the code in the guides: every `ts`/`tsx` block of the guides, and every `@example`
// that starts with its imports, is compiled
// against the built packages, exactly as a reader would paste it. Needs `npm run build` first.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** One code block of a guide, ready to compile. */
export interface Snippet {
  readonly file: string;
  /** Line of the block's first line of code in the guide (1-based). */
  readonly line: number;
  readonly code: string;
}

/** The names a line of the block brings in itself (`const a`, `function b`, `import { c as d }`). */
function declaredIn(code: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const m of code.matchAll(/\b(?:const|let|function|class|type|interface)\s+([\w$]+)/g))
    if (m[1]) names.add(m[1]);
  for (const m of code.matchAll(/\bimport\s+(?:type\s+)?([^;"']+?)\s+from\b/g))
    for (const part of (m[1] ?? "").replaceAll(/[{}]/g, "").split(",")) {
      const name = part.trim().split(/\s+/).at(-1);
      if (name) names.add(name);
    }
  return names;
}

/**
 * The code blocks of a guide. What belongs to the reader's app is declared in an HTML comment that no reader sees,
 * `<!-- host: … -->`, one declaration a line; it holds for the blocks after it, unless a block declares the name
 * itself. `<!-- snippet-skip: reason -->` right before a block leaves it out.
 */
export function snippetsOf(
  file: string,
  markdown: string,
): { readonly snippets: readonly Snippet[]; readonly skipped: number } {
  const snippets: Snippet[] = [];
  const host = new Map<string, string>();
  let skipped = 0;
  let skipNext = false;
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^<!-- snippet-skip: (?!-->)\S/.test(line)) skipNext = true;
    else if (line.startsWith("<!-- host:")) {
      for (; i < lines.length; i++) {
        const text = (lines[i] ?? "").replace("<!-- host:", "").replace("-->", "").trim();
        const name =
          /^(?:declare\s+)?(?:const|function|type|interface)\s+([\w$]+)/.exec(text)?.[1] ??
          /^import\s.*?([\w$]+)\s*\}?\s+from\b/.exec(text)?.[1];
        if (name) host.set(name, text);
        else if (text) throw new Error(`${file}:${i + 1}: cannot read the host line "${text}"`);
        if ((lines[i] ?? "").includes("-->")) break;
      }
    } else if (/^```\w*/.test(line)) {
      const start = i + 1;
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i] ?? ""); i++);
      if (!/^```tsx?\b/.test(line)) continue;
      if (skipNext) skipped++;
      else {
        const code = lines.slice(start, i).join("\n");
        const own = declaredIn(code);
        const missing = [...host].filter(([name]) => !own.has(name)).map(([, text]) => text);
        // Below the code, so the lines keep their numbers.
        snippets.push({
          file,
          line: start + 1,
          code: `${code}\n${missing.join("\n")}\nexport {};\n`,
        });
      }
      skipNext = false;
    }
  }
  return { snippets, skipped };
}

/** The guides whose code is checked. */
export function guides(root: string): string[] {
  const list = (dir: string): string[] =>
    readdirSync(join(root, dir))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `${dir}/${f}`);
  const packages = readdirSync(join(root, "packages"))
    .map((p) => `packages/${p}/README.md`)
    .filter((f) => existsSync(join(root, f)) && statSync(join(root, f)).isFile());
  return [
    "README.md",
    "INSTALL.md",
    "skills/muharrir/SKILL.md",
    ...packages,
    ...list("docs/guide"),
    ...list("docs/recipes"),
  ];
}

/** What an `@example` may use without declaring it: things every app has. One declaration a line. */
const EXAMPLE_HOST = readFileSync(join(import.meta.dirname, "../assets/example-host.txt"), "utf8")
  .trim()
  .split("\n");

/** The `@example` blocks of a source file that start with their imports, ready to paste. */
export function examplesOf(file: string, source: string): readonly Snippet[] {
  return [...source.matchAll(/^ \* ```tsx\n((?: \*.*\n)+?) \* ```$/gm)].flatMap((m) => {
    const code = (m[1] ?? "").replaceAll(/^ \* ?/gm, "");
    if (!code.startsWith("import ")) return [];
    const own = declaredIn(code);
    const host = EXAMPLE_HOST.filter((line) => !own.has(/const (\w+)/.exec(line)?.[1] ?? ""));
    const line = source.slice(0, m.index).split("\n").length + 1;
    return [{ file, line, code: `${code}${host.join("\n")}\nexport {};\n` }];
  });
}

/** The sources whose `@example` blocks are checked. */
function sources(root: string): string[] {
  return readdirSync(join(root, "packages")).flatMap((p) => {
    const dir = join(root, "packages", p, "src");
    if (p === "tools" || !existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => `packages/${p}/src/${f}`);
  });
}

/** Packages of other people that the guides mention and this repository does not install: their code is not checked. */
const FOREIGN = join(import.meta.dirname, "../assets/foreign-packages.d.ts");

/** Compile every snippet; returns the problems, each with the guide and line it is in. */
export function checkSnippets(root: string): {
  readonly problems: readonly string[];
  readonly checked: number;
  readonly skipped: number;
} {
  const dir = join(root, ".snippets");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const byFile = new Map<string, Snippet>();
  let skipped = 0;
  const add = (snippets: readonly Snippet[]): void => {
    for (const s of snippets) {
      const name = `${s.file.replaceAll(/[^\w]+/g, "-")}-${s.line}.tsx`;
      byFile.set(name, s);
      writeFileSync(join(dir, name), s.code);
    }
  };
  for (const file of guides(root)) {
    const found = snippetsOf(file, readFileSync(join(root, file), "utf8"));
    skipped += found.skipped;
    add(found.snippets);
  }
  for (const file of sources(root)) add(examplesOf(file, readFileSync(join(root, file), "utf8")));
  copyFileSync(FOREIGN, join(dir, "foreign.d.ts"));
  const compilerOptions = {
    target: "ES2023",
    lib: ["ES2023", "DOM", "DOM.Iterable"],
    module: "ESNext",
    moduleResolution: "Bundler",
    jsx: "react-jsx",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
  };
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions, files: ["foreign.d.ts", ...byFile.keys()] }),
  );
  const tsc = spawnSync("npx", ["tsc", "-p", dir, "--pretty", "false"], {
    cwd: root,
    encoding: "utf8",
  });
  const problems: string[] = [];
  for (const line of tsc.stdout.split("\n")) {
    const m = /^(?:.*[\\/])?([\w-]+\.tsx)\((\d+),\d+\): error (.*)$/.exec(line);
    const s = m?.[1] ? byFile.get(m[1]) : undefined;
    if (m && s) problems.push(`${s.file}:${s.line + Number(m[2]) - 1}: ${m[3]}`);
    else if (/^\S.*error TS/.test(line)) problems.push(line);
  }
  if (tsc.status !== 0 && problems.length === 0) problems.push(tsc.stderr || tsc.stdout);
  if (problems.length === 0) rmSync(dir, { recursive: true, force: true });
  return { problems, checked: byFile.size, skipped };
}
