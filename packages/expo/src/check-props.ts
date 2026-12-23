/** Names of the props that are allowed to be functions (native actions). */
export const ACTION_PROPS: readonly string[] = [
  "onChange",
  "signUpload",
  "searchUsers",
  "searchPages",
  "getAuthToken",
  "onEvent",
];

/** Why a value cannot cross the bridge. */
export type PropProblemKind =
  | "function"
  | "class-instance"
  | "cyclic"
  | "undefined-in-array"
  | "non-finite-number"
  | "bigint"
  | "symbol";

/** One value that would be lost or rejected by the bridge. */
export interface PropProblem {
  readonly path: string;
  readonly kind: PropProblemKind;
}

const isPlainObject = (v: object): boolean => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

function walk(value: unknown, path: string, seen: Set<object>, out: PropProblem[]): void {
  switch (typeof value) {
    case "function":
      out.push({ path, kind: "function" });
      return;
    case "bigint":
      out.push({ path, kind: "bigint" });
      return;
    case "symbol":
      out.push({ path, kind: "symbol" });
      return;
    case "number":
      if (!Number.isFinite(value)) out.push({ path, kind: "non-finite-number" });
      return;
    case "object":
      break;
    default:
      return;
  }
  if (value === null) return;
  if (seen.has(value)) {
    out.push({ path, kind: "cyclic" });
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (item === undefined) out.push({ path: `${path}[${i}]`, kind: "undefined-in-array" });
      else walk(item, `${path}[${i}]`, seen, out);
    });
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) walk(item, `${path}.${key}`, seen, out);
    }
  } else {
    out.push({ path, kind: "class-instance" });
  }
  seen.delete(value);
}

/**
 * Find everything in a props object that cannot cross the Expo DOM bridge: functions anywhere except the named
 * native actions, class instances (`Date`, `Map`, `File`, components…), cycles, `undefined` array holes, `NaN`/`Infinity`.
 * Plain objects with `undefined` fields are fine (they are dropped).
 *
 * @example
 * checkDomProps({ preset: "blocks", onChange: async () => {} }); // []
 * checkDomProps({ content: new Date() }); // [{ path: "props.content", kind: "class-instance" }]
 * @since 1.0.0
 */
export function checkDomProps(props: Readonly<Record<string, unknown>>): readonly PropProblem[] {
  const out: PropProblem[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (typeof value === "function" && ACTION_PROPS.includes(key)) continue;
    walk(value, `props.${key}`, new Set(), out);
  }
  return out;
}
