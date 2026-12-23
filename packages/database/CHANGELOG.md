# @muharrir/database

## 1.1.0

### Added

- Touch: move cards, items, rows and columns, and create events by dragging. A swipe still scrolls.
- The timeline header has two rows, the month above its days.

### Changed

- The views are redrawn for phones and for reading, with the editor's own menus in place of browser selects.
- Overlapping events in the week view cascade.
- A long table renders only the rows that came into view.

### Fixed

- Grid lines no longer run through the axis numbers of a right-to-left chart.
- A quick drag lands where the pointer was let go in every browser.
- A panel closes with a press elsewhere and with Escape.
- The summary row does not repeat a sum after its column was hidden and shown.

## 1.0.0

The database block: typed fields with relation, rollup and formula, seven views, CSV import and export, an adapter contract, an in-memory adapter and a static renderer.
