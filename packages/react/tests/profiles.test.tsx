import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Editor as LeanEditor } from "../src/lean.ts";
import {
  ArticleEditor,
  ChatEditor,
  CommentEditor,
  InlineEditor,
  MiniEditor,
} from "../src/profiles.tsx";

const doc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
};

describe("EC-PKG-07 · profile editors (@muharrir/react/profiles)", () => {
  it.each([
    ["inline", InlineEditor],
    ["mini", MiniEditor],
    ["chat", ChatEditor],
    ["comment", CommentEditor],
    ["article", ArticleEditor],
  ] as const)(
    "%s editor renders an editable surface with only its profile",
    async (_n, Profile) => {
      let features: ReadonlySet<string> = new Set();
      render(
        <Profile
          content={doc}
          bubble={false}
          onReady={(e) => {
            features = e.features;
          }}
        />,
      );
      const surface = await screen.findByRole("textbox");
      expect(surface.textContent).toBe("hello");
      expect(features.has("bold")).toBe(true);
      expect(features.has("table")).toBe(false);
      expect(features.has("database")).toBe(false);
    },
  );

  it("the lean Editor without a catalogue explains what to do instead of rendering a broken editor", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<LeanEditor preset="blocks" content={doc} />)).toThrow(/catalogue/);
    error.mockRestore();
  });
});

describe("EC-PKG-08/10 · profile editors: locales and engine services are opt-in", () => {
  it("a profile editor is English and has no engine services unless asked", async () => {
    let seen: { locale: string; search: boolean; agent: boolean } | null = null;
    render(
      <MiniEditor
        content={doc}
        bubble={false}
        locale="ar"
        onReady={(e) => {
          seen = {
            locale: e.locale,
            search: e.search.available,
            agent: (() => {
              try {
                e.agent.manifest();
                return true;
              } catch {
                return false;
              }
            })(),
          };
        }}
      />,
    );
    await screen.findByRole("textbox");
    // "ar" by name is a full-entry feature: the profile editor falls back to English and has no services.
    expect(seen).toEqual({ locale: "en", search: false, agent: false });
  });

  it("a definition and installed services are honored", async () => {
    const { LOCALES, searchService, agentService } = await import("@muharrir/core");
    let seen: { locale: string; dir: string; search: boolean; agent: boolean } | null = null;
    render(
      <MiniEditor
        content={doc}
        bubble={false}
        {...(LOCALES["ar"] ? { locale: LOCALES["ar"] } : {})}
        services={{ search: searchService, agent: agentService }}
        onReady={(e) => {
          seen = {
            locale: e.locale,
            dir: e.dir,
            search: e.search.available,
            agent: (() => {
              try {
                e.agent.manifest();
                return true;
              } catch {
                return false;
              }
            })(),
          };
        }}
      />,
    );
    await screen.findByRole("textbox");
    expect(seen).toEqual({ locale: "ar", dir: "rtl", search: true, agent: true });
  });
});
