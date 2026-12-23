# @muharrir/core

## 1.1.0

### Added

- Due dates on checklist items in English and Arabic: "tue 5pm", "in 3 days", "بعد يومين". The `@` menu previews what the words mean. Off by default (`due`).
- Tags (`#tag`), links between notes (`[[`) and links to a block. Off by default (`tag`, `noteLink`).
- `blocks.moveWrapped`: a list item can be dropped anywhere, and a paragraph between list items becomes an item. One undo step.
- `paste.remoteImages: "drop"` leaves the alternative text in place of a picture from another site.
- `behaviors.typography: "quotes"` turns on curly quotes and the ellipsis only.
- `uploads.insertFiles` takes `{ pos, before: true }`.
- Every built-in emoji has an Arabic name (`EmojiEntry.ar`, `emojiLabel`), and `searchEmoji` finds it.
- `label` on an agent tool says what the tool does, in the reader's language.

### Changed

- Less code at first load. The paste cleaner, the tag and due date scanners, the emoji catalog, the embed view, the audio player and the upload checks are now separate chunks.
- A policy's `redact` covers HTML, Markdown and text exports. Exports no longer carry `blob:` addresses; the report lists files that were not uploaded.
- A line with no letter yet follows the direction of the text before it, so an empty line stays on the right in a right-to-left page.
- `blocks.turnInto` keeps direction, alignment, colors, indent and language.
- Typing in long documents and pasting large pages do less work.
- `re2js` is 2.8.7. Earlier versions could take quadratic time on a pattern with a lookbehind.

### Fixed

- Working together over `openOtSync`: no text is lost when one person sorts or moves blocks while another types in them.
- Markdown with a sidecar that was edited in another app keeps its comments, colors and new paragraphs.
- A key pressed right after the caret moved acts at the new place.
- Enter over a selection that starts in a list item and ends in another block.
- Safari: the caret scrolls by one line, and table cells chosen with a quick drag stay chosen.
- The caret keys in an Arabic line without a stored direction.
- An edit from someone else no longer shows you as typing.

## 1.0.0

The headless engine: features for every block, mark, shortcut and paste rule, eight presets over one schema, block ids, JSON, HTML, Markdown and text, search and replace, a journal with recovery, uploads, comments, and an operational transform client.
