/** A group of pages in the navigation. `files` are listed first and in this order; `rest` takes what else matches. */
export interface NavGroup {
  readonly title: string;
  /** The title in Arabic. */
  readonly titleAr: string;
  readonly files?: readonly string[];
  readonly rest?: RegExp;
  /** Folded away by default, and searched by title and heading only. */
  readonly notes?: boolean;
}

/**
 * The navigation of the documentation, in reading order. A guide in Arabic has the same file name in `docs/guide/ar`
 * (`docs/guide/start.md` is `docs/guide/ar/start.md`), and `INSTALL.md` is `docs/guide/ar/install.md`.
 */
export const NAV: readonly NavGroup[] = [
  {
    title: "Start",
    titleAr: "البداية",
    files: [
      "docs/guide/start.md",
      "INSTALL.md",
      "docs/guide/frameworks.md",
      "docs/guide/migrate.md",
      "docs/guide/troubleshooting.md",
    ],
  },
  {
    title: "Write and store",
    titleAr: "الكتابة والحفظ",
    files: [
      "docs/guide/content.md",
      "docs/guide/saving.md",
      "docs/guide/versions.md",
      "docs/guide/import-export.md",
      "docs/guide/ssr.md",
      "docs/guide/security.md",
    ],
  },
  {
    title: "Look and feel",
    titleAr: "الشكل والاستخدام",
    files: [
      "docs/guide/styling.md",
      "docs/guide/toolbar.md",
      "docs/guide/custom-block.md",
      "docs/guide/keyboard.md",
      "docs/guide/accessibility.md",
      "docs/guide/arabic.md",
    ],
  },
  {
    title: "Features",
    titleAr: "المزايا",
    files: [
      "docs/guide/features.md",
      "docs/guide/tables.md",
      "docs/guide/media.md",
      "docs/guide/comments.md",
      "docs/guide/chat.md",
      "docs/guide/search.md",
      "docs/guide/databases.md",
      "docs/guide/collaboration.md",
      "docs/guide/ai.md",
      "docs/guide/performance.md",
      "docs/guide/testing.md",
    ],
  },
  {
    title: "Reference",
    titleAr: "المرجع",
    files: [
      "docs/generated/reference/editor-props.md",
      "docs/generated/reference/features.md",
      "docs/generated/reference/shortcuts.md",
      "docs/generated/reference/tokens.md",
    ],
    rest: /^packages\/[^/]+\/README\.md$/,
  },
  {
    title: "Recipes",
    titleAr: "وصفات",
    files: [
      "docs/recipes/README.md",
      "docs/recipes/customize.md",
      "docs/recipes/host-css.md",
      "docs/recipes/drafts-and-nested.md",
      "docs/recipes/uploads-r2.md",
      "docs/recipes/openrouter-proxy.md",
      "docs/recipes/expo.md",
      "docs/recipes/csp.md",
      "docs/recipes/enterprise-policy.md",
      "docs/recipes/observability.md",
    ],
  },
];
