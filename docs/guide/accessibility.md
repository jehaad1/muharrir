# Accessibility

The editor works with a keyboard, names its controls and announces what changes. This page has the few things that are left to you.

## Give each editor a name

People who use a screen reader hear it when they enter the text:

```tsx
import { Editor } from "@muharrir/react";

<Editor ariaLabel="Meeting notes" />;
```

If a visible heading already names the editor, use the same words.

## Let people leave

`Tab` indents in block editors. `Esc`, then `Tab` moves on to the next control. Say so near the editor if it is part of a form, or set `tabMode` to `focus`. See [Keyboard](keyboard.md).

## Check a document

`editor.diagnostics.a11y()` finds images without alternative text, skipped heading levels, tables without a header and empty links:

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
for (const issue of editor.diagnostics.a11y()) console.log(issue.code, issue.blockId);
```

It reads the whole document, so run it before publishing and not while someone types.

To ask for alternative text on every image, turn on `requireAlt`:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" features={{ image: { requireAlt: true } }} />;
```

## Headings on your page

A document that starts with a level 1 heading adds a second one to a page that has its own. Offer levels that fit under your title:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="article" features={{ heading: { levels: [2, 3, 4] } }} />;
```

## Motion and contrast

Motion stops when the system asks for less. Web views that do not pass this on can set `motion="reduce"`. The built-in colors are checked against WCAG AA in light and dark. If you change them, check yours.

On a touch screen the controls are at least 44 px high.

## Your own parts

Toolbar buttons and menu rows you add get their name from `label`. A component that replaces a built-in part brings its own names, roles and keys.

## What has been checked

The automated checks (axe, keyboard tests, contrast) run on every change. A review by people who use screen readers has not been done.
