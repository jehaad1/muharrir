import type { FeatureDefinition } from "@muharrir/core";
import { build, createEditor, defineFeature } from "@muharrir/core";
import { describe, expect, it } from "vitest";

// Third-party features extend the typed registries by module augmentation.
declare module "@muharrir/core" {
  interface FeatureOptionsMap {
    progress: { max: number };
  }
  interface NodeAttrsMap {
    progress: { value: number; label: string | null };
  }
}

const progress: FeatureDefinition<"progress", { max: number }> = defineFeature({
  id: "progress",
  group: "inline",
  options: { max: 100 },
  extensions: () => [],
});

describe("type-level API (compile-time; enforced by `tsc -p tsconfig.test.json`)", () => {
  it("accepts valid configuration", () => {
    const ed = createEditor({
      preset: "blocks",
      features: {
        heading: { levels: [1, 2, 3] },
        link: { openInNewTab: false },
        history: false,
        progress: { max: 5 },
      },
      extend: [progress],
    });
    expect(ed.features.has("heading")).toBe(true);
    ed.destroy();
  });

  it("rejects invalid configuration at compile time", () => {
    const bad = () => {
      // @ts-expect-error unknown feature id (typo)
      createEditor({ features: { headin: true } });
      // @ts-expect-error heading level 7 does not exist
      createEditor({ features: { heading: { levels: [7] } } });
      // @ts-expect-error option type mismatch
      createEditor({ features: { link: { openInNewTab: "yes" } } });
      // @ts-expect-error unknown preset
      createEditor({ preset: "giant" });
    };
    expect(typeof bad).toBe("function");
  });

  it("types commands, events and builders", () => {
    const check = () => {
      const ed = createEditor();
      ed.commands.setHeading({ level: 2 });
      // @ts-expect-error level out of range
      ed.commands.setHeading({ level: 7 });
      // @ts-expect-error unknown command
      ed.commands.explode();
      ed.on("change", (e) => e.version);
      // @ts-expect-error unknown event
      ed.on("nope", () => undefined);
      ed.t.t("block.paragraph");
      // @ts-expect-error unknown message key
      ed.t.t("block.nope");
      build.node("heading", { level: 3 }, build.text("x"));
      // @ts-expect-error heading level must be 1..6
      build.node("heading", { level: 9 });
      build.mark("link", { href: "https://x.dev", title: null });
      // @ts-expect-error link needs href
      build.mark("link", { title: "x" });
      build.node("progress", { value: 3 });
    };
    expect(typeof check).toBe("function");
  });
});
