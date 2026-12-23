# Positions

Menus, handles, cursors of others and search hits must sit where they belong: from right to left, inside scrolling boxes, under zoom, in Shadow DOM and above a phone keyboard.

## 1. Where menus go wrong

ProseMirror's `coordsAtPos` is exact. The errors come from the place where a menu is mounted. Inside a parent with CSS `zoom` or a `transform`, a menu is scaled again and lands in the wrong place. At the top of the page it is exact. This decides most of what follows.

## 2. One module measures

All measuring is in `packages/react/src/geometry` and in the position service of the kernel. The `geometry` check refuses `getBoundingClientRect` elsewhere, unless a comment explains why.

The service answers: the box of a caret, the boxes of a selection, an anchor for a menu (`first-line`, `last-line` or `union`), the direction at a position, and `snap()` to a device pixel.

A component uses `useAnchored`. It places the element before the first paint, flips and shifts it, follows scrolling and resizing, and keeps clear of the docked toolbar.

## 3. Where overlays are mounted

`resolvePortalHost` walks up from the editor and looks for a parent that would move an overlay: `transform`, `perspective`, `filter`, `backdrop-filter`, `contain`, `will-change`, `container-type` or `zoom`. The choice, in order:

1. The top layer of the browser, through `popover="manual"`.
2. The body, or the root of the shadow tree.
3. The editor itself, if no parent is in the way.

The host element is not inside `.muharrir-root`, so theme, direction, safe areas and motion settings are copied to it (`mirrorHostEnvironment`).

Opacity hides an overlay until it is placed, and not `visibility`, which would block the focus. Entry animations use `translate`, `scale` and `opacity`. The `transform` property carries the position.

## 4. Direction

Placements are `start` and `end`. The direction is the one of the block at the anchor and not of the page. Menus at the caret start at the caret. The toolbar over a selection starts at the start of its first line. Handles are in the margin at the start side.

## 5. Special places

| Place | Rule |
| --- | --- |
| Scaled parent | Drag distances are divided by the real scale |
| Shadow DOM | The active element and the event path are read from the editor's own root |
| Sticky header | Name its height with the CSS property `scroll-padding-top` on the page |
| Late fonts and pictures | Overlays move with them. Pictures keep a box with their proportions |
| Browser zoom | Nothing special. Coordinates already include it |

### Mobile keyboard

`visualViewport` is the truth. On iOS the page keeps its height under the keyboard. On Android it may shrink. Docked parts use the variable `--muharrir-keyboard-inset`. Pinch zoom also changes the visual viewport and is not a keyboard.

## 6. Tests

Accuracy is measured in a browser, because jsdom has no layout. The tests compare an overlay with the box of its anchor in plain pages, nested scrolling, zoom, transforms, Shadow DOM, right to left, and a phone size. The rows are under `EC-POS` in [`edge-cases.md`](edge-cases.md).
