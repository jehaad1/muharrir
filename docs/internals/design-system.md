# Design system

How the interface is built and styled. To change its look, start with the [styling guide](../guide/styling.md). All variables are listed in [style variables](../generated/reference/tokens.md).

## 1. Principles

- The text comes first. Controls appear where they are needed and leave again.
- Calm colors, one accent, thin borders.
- The page does not move while someone types. Pictures and embeds keep a box of their size.
- Everything works from right to left, in the dark, by keyboard and by touch. These are not extras.
- The host wins. Any CSS outside our layers beats ours.

## 2. Parts by preset

`blocks` has a handle beside each block, a slash menu and a toolbar over the selection. `document` has a fixed toolbar and page breaks. `article` is `blocks` without the parts that a text does not need. `comment`, `chat`, `mini` and `inline` have less and less around the text. On touch screens a toolbar is docked above the keyboard.

## 3. Variables

### 3.1 Groups

Colors for surfaces, text, borders and accent, colors for content, spacing, radius, shadow, type, motion, sizes of controls, and layers. Names start with `--muharrir-`.

### 3.2 Themes

`theme` is `light`, `dark` or `system`. It sets `data-muharrir-theme` on the root. Themes only change variables.

### 3.3 Palette and contrast gate

`packages/tools/src/palette.ts` makes the palette from hues in OKLCH and writes `palette.generated.css`. It refuses to write if one of these fails, in light or dark:

| Pair | Minimum |
| --- | --- |
| Colored text on the page, and on its own tint | 4.5 |
| Normal text on every tint | 7 |
| Accent on the page | 4.5 |
| Borders that show where a control is | 3 |

So red text on a red background stays readable. Tints have little chroma. Run `node packages/tools/src/gen-palette.ts` after a change. Do not edit the generated file.

Finished tasks are dimmed and struck through. The dimmed text still has a contrast of 4.5. Sub-tasks keep their own state.

### 3.4 Type

No fonts are included. The default is the system font with fonts for Arabic behind it. The `fonts` option adds yours.

## 4. Layers and names

```css
@layer muharrir.tokens, muharrir.base, muharrir.content, muharrir.ui, muharrir.overrides;
```

There is no `!important`. Every selector is inside `.muharrir-root`. Classes are `muharrir-block__element`. States are `data-*` attributes. Classes, attributes and variables are part of the public API.

A reset without a layer, such as the one of Tailwind 3, beats every layer. For such pages there is `muharrir.flat.css`. See [host CSS](../recipes/host-css.md).

## 5. Parts

### 5.1 Lists of choices

The slash menu, mentions, emoji and the command palette share one list: a filter that folds accents and Arabic forms, groups, arrows, `Enter`, `Esc`. The focus stays in the text. Letters after `/` filter and are removed when something is chosen.

### 5.2 Toolbar over the selection

It appears when the selection rests, at the start of its first line, and never covers it. It closes on typing. Colors, turn-into and links open from it.

### 5.3 Handle and block menu

The handle is at the start side of the first line of a block. Dragging moves the block, a click opens the menu. The menu has turn into, color, duplicate, move, sort for containers, direction, language, copy, clear formatting, lock and delete. A row that cannot act is not shown.

### 5.4 Fixed toolbar

It never wraps. What does not fit goes into one menu at the end.

### 5.5 Links, media, tables

A link opens a small panel with the address. A selected picture shows its tools and handles for its width. Table rows and columns have grips to select and drag them, and "+" handles at the ends.

### 5.6 Find, comments, versions

Panels that do not cover the text they are about. They return the focus when they close.

### 5.7 Notices

Short messages at the bottom with at most one action. They are also announced. With `notices={false}` your page shows them.

### 5.16 Mobile toolbar

Docked above the keyboard with `visualViewport` and the safe area. What it shows follows the context: text, selection, block or table. It scrolls sideways. Controls are 44 pixels. It gives the document extra room at the end, so that the last line can scroll above it.

## 6. Motion

Short and only to explain where something came from. `prefers-reduced-motion` and `data-muharrir-motion="reduce"` set the durations to almost nothing. Overlays never animate `transform`, because it holds their position.

## 7. Width

Parts respond to the width of the editor (container queries) and not to the window. So an editor in a side panel looks right on a large screen.

## 8. Accessibility

See [`accessibility.md`](accessibility.md).

## 9. Right to left

| Part | From right to left |
| --- | --- |
| Handle, markers, checkboxes, quote line | On the right |
| Arrows that point somewhere | Mirrored |
| Submenus and the arrow keys for them | To the left |
| First column of a table or of columns | On the right |
| Code | Stays left to right, aligned to the start |
| Shortcuts such as `⌘D` | Stay left to right |

## 10. Looking at changes

Look at every change to the interface in light and dark, in English and Arabic, and at phone width. The browser tests write pictures to `.screenshots/`, which git ignores.
