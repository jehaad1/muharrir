# Living with host CSS

A page often has styles of its own that change lists, headings and buttons everywhere. This page helps you pick the right stylesheet so the editor looks as it should.

| Your page has | Use |
| --- | --- |
| No reset | `@muharrir/styles/muharrir.css` |
| Tailwind 4 | `muharrir.css`, with the order of layers below |
| Tailwind 3, normalize.css or another reset outside a layer | `muharrir.flat.css`, after the reset |
| Rules with `!important` on everything | A shadow root |

## Tailwind 4

```css
/* app/globals.css: the order must come first */
@layer theme, base, muharrir, components, utilities;
@import "tailwindcss";
@import "@muharrir/styles/muharrir.css";
```

Your utilities come last, so they win over the editor.

## Tailwind 3 and other resets

```ts
import "./globals.css";                    // has the reset
import "@muharrir/styles/muharrir.flat.css";     // after it
```

`muharrir.css` keeps its rules in a cascade layer, and any rule outside a layer beats them. That is good for your classes and bad when a reset does it. `muharrir.flat.css` has the same rules without layers, so the reset loses.

The price is that your own rules need a stronger selector to change the editor. The `classNames` prop helps there.

## A shadow root

```tsx
import css from "@muharrir/styles/muharrir.css?inline";   // the stylesheet as text, in Vite
import { Editor } from "@muharrir/react";

<Editor preset="blocks" shadow={{ styles: [css] }} />
```

Nothing from the page gets in, and nothing gets out. Load fonts in the page itself, because a shadow root cannot load them. The font variables still work.

## What was tested

The results come from small copies of these resets, not from the real packages of Tailwind and normalize.css.
