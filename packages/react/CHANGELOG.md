# @muharrir/react

## 1.1.0

### Added

- `ui`, `slots`, `components` and `classNames` on `<Editor>`: add, remove and reorder menu rows, fill places around the text, replace built-in parts and style them by class. A toolbar list can hold your own buttons (`ToolbarCustomItem`).
- A small selection bar for touch, and table commands in the docked toolbar.
- The due date popover, the tag and note link menus, and a clear-formatting button.
- `<Editor notices={false}>` leaves notices to the host.
- `Overlay` tells `onDismiss` the reason: `"escape"`, `"outside"` or `"detached"`.

### Changed

- The fixed toolbar never wraps. What does not fit moves into one "more" button.
- The block menu keeps daily actions on its first level. The slash menu is grouped while nothing is typed.
- The highlight button is a color menu, like text color.
- The block handle stays with the row under the pointer. On touch it lives in the docked toolbar.
- Undo and redo are announced to assistive technology.
- Shortcuts on a Mac are written in Apple's order.
- `editor.focus()` has the focus at once.

### Fixed

- Overlays work inside a native `<dialog>`, clear sticky headers and never cover the words they belong to.
- The caret scrolls into view by the least amount and respects `scroll-padding`.
- A block drag survives edits from other people and stays in its own editor.
- `Alt+Arrow` in a table works from the first press, also in a shadow root.
- Nested editors and static documents keep their height when they open.
- A chat message is not sent twice when the tab that delivers it closes.

## 1.0.0

`<Editor>`, `<Content>` and the default UI: toolbars, slash menu, block handle, command palette, find and replace, comments, version history and a mobile toolbar. Entries: full, `/lean`, `/profiles` and `/ssr`.
