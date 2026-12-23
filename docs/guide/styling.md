# Styling

The look comes from CSS variables. Set a few and the whole editor follows, in light and dark.

<!-- demo: styling -->

## Colors, type and corners

Set the variables on `.muharrir-root`, or on one editor with `className` or `style`:

```css
.muharrir-root {
  --muharrir-accent: #2c6e63;
  --muharrir-font-sans: "Inter", system-ui, sans-serif;
  --muharrir-radius-md: 6px;
  --muharrir-content-width: 720px;
}
```

[All style variables](../generated/reference/tokens.md) lists each one with its default. The built-in colors are checked for contrast. Check your own.

## Light and dark

```tsx
import { Editor } from "@muharrir/react";

<Editor theme="system" />;
```

`theme` is `light`, `dark` or `system`. Without it the editor follows the system.

A color you set applies to both. To give dark mode its own value, set it twice, once for each way to get there:

```css
.muharrir-root[data-muharrir-theme="dark"] {
  --muharrir-accent: #7ad1b4;
}
@media (prefers-color-scheme: dark) {
  .muharrir-root:not([data-muharrir-theme="light"]) {
    --muharrir-accent: #7ad1b4;
  }
}
```

## Size, width, frame

```tsx
import { Editor } from "@muharrir/react";

<Editor width="wide" frame="none" />;
```

- `width` is `narrow`, `default`, `wide` or `full`. It limits the lines of text, not the editor.
- `frame="none"` removes the border, for an editor that is part of your page.
- `--muharrir-control-sm`, `-md` and `-lg` set the height of controls. On a touch screen the editor raises them to at least 44 px.

## Class names and Tailwind

Every part takes your classes:

```tsx
import { Editor } from "@muharrir/react";

<Editor classNames={{ content: "max-w-3xl", toolbar: "border-0" }} />;
```

The parts are `root`, `editor`, `toolbar`, `content`, `statusBar`, `bubble`, `slash`, `blockMenu`, `handle` and `mobileToolbar`.

The styles live in the cascade layer `muharrir`, so your own classes win without `!important`. Some resets flatten lists and headings. See [Living with host CSS](../recipes/host-css.md).

## Fonts

Offer your own font in the font menu. The editor loads it and shows the fallback until it arrives:

```tsx
import { Editor } from "@muharrir/react";

const fonts = {
  brand: { label: "Brand", name: "Brand Sans", src: ["/fonts/brand.woff2"], fallback: "Georgia, serif" },
};

export const Page = () => (
  <Editor
    preset="document"
    fonts={fonts}
    features={{ fontFamily: { families: ["sans", "serif", "mono", "brand"] } }}
  />
);
```

## Keep the page's CSS out

If the styles of the page break the editor and you cannot change them, put the editor in a shadow root:

```tsx
import css from "@muharrir/styles/muharrir.css?inline";
import { Editor } from "@muharrir/react";

<Editor shadow={{ styles: [css] }} />;
```

`?inline` is how Vite gives you a stylesheet as text. Other bundlers have their own way.

## Change the parts themselves

To add buttons, move menus or replace a whole part, see [Toolbar and menus](toolbar.md).
