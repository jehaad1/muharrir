import { describe, expect, it } from "vitest";
import type { DatabaseAction } from "../src/adapter.ts";
import { resolveCapabilities } from "../src/ui/capabilities.ts";

const all = (): boolean => true;
const only =
  (...allowed: DatabaseAction[]) =>
  (a: DatabaseAction): boolean =>
    allowed.includes(a);

describe("EC-DBX-35 · database capabilities", () => {
  it("everything is on by default", () => {
    expect(Object.values(resolveCapabilities(undefined, all)).every(Boolean)).toBe(true);
  });
  it("a switch can only take an ability away", () => {
    const cap = resolveCapabilities({ reorderFields: false, createRange: false }, all);
    expect(cap.reorderFields).toBe(false);
    expect(cap.createRange).toBe(false);
    expect(cap.reorderRows).toBe(true);
  });
  it("permissions win over switches: a viewer who cannot edit the schema gets no field or column handles", () => {
    const cap = resolveCapabilities({}, only("updateRow", "createRow", "editView"));
    expect(cap.reorderRows).toBe(true);
    expect(cap.addRows).toBe(true);
    expect(cap.reorderFields).toBe(true);
    expect(cap.addFields).toBe(false);
    expect(cap.addColumns).toBe(false);
    expect(cap.reorderColumns).toBe(false);
  });
  it("a read-only viewer gets nothing", () => {
    expect(Object.values(resolveCapabilities({}, () => false)).some(Boolean)).toBe(false);
  });
});
