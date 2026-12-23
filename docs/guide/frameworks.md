# Next.js, Vite and other setups

The editor is a client component and one stylesheet. This page shows where each goes in the common setups.

## Next.js, App Router

Import the stylesheet in the root layout:

```tsx
// app/layout.tsx
import "@muharrir/styles/muharrir.css";
import type { ReactNode } from "react";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

Put the editor in a file that starts with `"use client"`. The page around it can stay a server component:

```tsx
// app/note-editor.tsx
"use client";
import { Editor } from "@muharrir/react";

export const NoteEditor = () => <Editor preset="blocks" />;
```

The server sends the document as readable HTML, and the live editor takes its place after the page loads. [Server rendering](ssr.md) has the details.

## Next.js, Pages Router

Import the stylesheet in `pages/_app.tsx`. Then use the editor in any page. No `"use client"` is needed:

```tsx
// pages/index.tsx
import { Editor } from "@muharrir/react";

export default function Home() {
  return <Editor preset="blocks" />;
}
```

## Vite

```tsx
// src/main.tsx
import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";
import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (root) createRoot(root).render(<Editor preset="blocks" />);
```

There is nothing to add to `vite.config.ts`.

## Tailwind

With Tailwind 4, name the layers in this order before the imports, so that your utilities win:

```css
@layer theme, base, muharrir, components, utilities;
@import "tailwindcss";
@import "@muharrir/styles/muharrir.css";
```

With Tailwind 3, or any reset that is not in a layer, import `@muharrir/styles/muharrir.flat.css` after the reset instead. [Living with host CSS](../recipes/host-css.md) explains why.

## Expo

The editor runs in a DOM component. [Expo](../recipes/expo.md) has the whole setup. It is experimental and has not been run on real devices.

## Without React

`@muharrir/core` runs in the browser, in Node and in workers. It needs no React, and no DOM until you mount it:

```ts
import { createEditor } from "@muharrir/core";

const element = document.getElementById("editor");
const editor = createEditor({ preset: "blocks" });
if (element) editor.mount(element);
```

You get the engine without menus and toolbars. Those are React components. Call `editor.destroy()` when you are done.

## A strict content security policy

The editor never uses `eval` or inline scripts. Tables need inline styles for their column widths. See [Strict CSP](../recipes/csp.md).
