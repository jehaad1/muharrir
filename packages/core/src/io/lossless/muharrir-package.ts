import { MuharrirError } from "../../internal/errors.ts";
import { isRecord, type JSONObject } from "../../internal/json.ts";
import { CURRENT_SCHEMA_VERSION } from "../../schema/constants.ts";
import type { Issue } from "../../schema/issues.ts";
import { hashJSON, hashString } from "../../stores/hash.ts";
import { readZip, writeZip, type ZipEntry } from "./zip.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Optional content of a package. */
export interface PackageContents {
  readonly document: JSONObject;
  /** Embedded assets by relative path (`assets/<name>`). */
  readonly assets?: Readonly<Record<string, Uint8Array>>;
  readonly comments?: JSONObject;
  readonly meta?: JSONObject;
}

/** `manifest.json` of a `.muharrir` package. */
export interface PackageManifest {
  readonly format: "muharrir-package";
  readonly version: 1;
  readonly schemaVersion: number;
  readonly documentHash: string;
  readonly files: Readonly<Record<string, { readonly size: number; readonly hash: string }>>;
}

const hashBytes = (data: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < data.length; i++) s += String.fromCharCode(data[i] ?? 0);
  return hashString(s);
};

/**
 * Export a lossless `.muharrir` package (a standard ZIP): manifest, document, assets, comments. Deterministic bytes.
 * @example
 * ```tsx
 * import { exportPackage, importPackage } from "@muharrir/core";
 *
 * const bytes = exportPackage({ document: editor.getJSON() });
 * importPackage(bytes).document;
 * ```
 */
export function exportPackage(contents: PackageContents): Uint8Array {
  const files: ZipEntry[] = [];
  const add = (path: string, data: Uint8Array): void => {
    files.push({ path, data });
  };
  add("document.json", encoder.encode(JSON.stringify(contents.document)));
  if (contents.comments) add("comments.json", encoder.encode(JSON.stringify(contents.comments)));
  if (contents.meta) add("meta.json", encoder.encode(JSON.stringify(contents.meta)));
  for (const path of Object.keys(contents.assets ?? {}).sort()) {
    if (!path.startsWith("assets/") || path.includes(".."))
      throw new MuharrirError("E_INVALID_ARGUMENT", `Asset path must be under assets/: "${path}".`);
    add(path, contents.assets?.[path] ?? new Uint8Array());
  }
  const manifest: PackageManifest = {
    format: "muharrir-package",
    version: 1,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    documentHash: hashJSON(contents.document),
    files: Object.fromEntries(
      files.map((f) => [f.path, { size: f.data.length, hash: hashBytes(f.data) }]),
    ),
  };
  return writeZip([
    { path: "manifest.json", data: encoder.encode(JSON.stringify(manifest)) },
    ...files,
  ]);
}

/** Result of importing a package. */
export interface ImportedPackage {
  readonly document: JSONObject;
  readonly assets: Readonly<Record<string, Uint8Array>>;
  readonly comments?: JSONObject;
  readonly meta?: JSONObject;
  readonly manifest: PackageManifest;
  readonly issues: readonly Issue[];
}

/** Import and verify a `.muharrir` package: every file hash and the document hash must match (no silent corruption). */
export function importPackage(bytes: Uint8Array): ImportedPackage {
  const entries = new Map(readZip(bytes).map((e) => [e.path, e.data]));
  const manifestBytes = entries.get("manifest.json");
  if (!manifestBytes)
    throw new MuharrirError("E_SCHEMA", "Not a Muharrir package: manifest.json is missing.");
  const manifest = JSON.parse(decoder.decode(manifestBytes)) as PackageManifest;
  if (manifest.format !== "muharrir-package" || manifest.version !== 1) {
    throw new MuharrirError(
      "E_UNSUPPORTED",
      `Unsupported package format "${String(manifest.format)}" v${String(manifest.version)}.`,
    );
  }
  const issues: Issue[] = [];
  for (const [path, info] of Object.entries(manifest.files)) {
    const data = entries.get(path);
    if (!data) throw new MuharrirError("E_SCHEMA", `Package is incomplete: "${path}" is missing.`);
    if (data.length !== info.size || hashBytes(data) !== info.hash)
      throw new MuharrirError("E_SCHEMA", `Package file "${path}" failed its integrity check.`);
  }
  const docBytes = entries.get("document.json");
  if (!docBytes) throw new MuharrirError("E_SCHEMA", "Package has no document.json.");
  const document = JSON.parse(decoder.decode(docBytes)) as JSONObject;
  if (hashJSON(document) !== manifest.documentHash)
    throw new MuharrirError("E_SCHEMA", "Document hash mismatch: the package was modified.");
  if (manifest.schemaVersion > CURRENT_SCHEMA_VERSION) {
    issues.push({
      severity: "warn",
      code: "newer-schema",
      message: `Package schema v${manifest.schemaVersion} is newer than supported v${CURRENT_SCHEMA_VERSION}.`,
      path: "/manifest",
    });
  }
  const assets: Record<string, Uint8Array> = {};
  for (const [path, data] of entries) if (path.startsWith("assets/")) assets[path] = data;
  const read = (path: string): JSONObject | undefined => {
    const b = entries.get(path);
    const v = b ? (JSON.parse(decoder.decode(b)) as unknown) : undefined;
    return isRecord(v) ? (v as JSONObject) : undefined;
  };
  const comments = read("comments.json");
  const meta = read("meta.json");
  return {
    document,
    assets,
    ...(comments ? { comments } : {}),
    ...(meta ? { meta } : {}),
    manifest,
    issues,
  };
}
