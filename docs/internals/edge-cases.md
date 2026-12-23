# Edge cases

Situations that break editors, and what this one should do. A test that covers a row has the id of the row in its name, for example `EC-TBL-01`. `npm run lint:scripts` counts the rows that a test names, and the number may not go down.

Some rows have no automated test yet. Read those as a requirement and not as a promise. Rows marked **M** need a person with a real device or a screen reader.

The last column says which kind of test fits: **U** unit, **P** property or fuzz, **E** and **A** end to end in a browser, **V** pictures, **B** benchmark, **M** by hand, **CI** a check in the pipeline.

To add a case, add a row and a failing test first.

## 1. Selection & caret

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SEL-01 | Caret before/after an atom block at doc start/end (image, divider, table, database) | Gap cursor appears; typing creates a paragraph at that gap; arrow keys enter/leave | E |
| EC-SEL-02 | `Enter` while an atom block is selected | Media with caption → focus caption; math → open editor; embed/bookmark → edit URL; divider/TOC/page break → new empty paragraph below | E |
| EC-SEL-03 | `Backspace`/`Delete` with atom selected | First press selects (outline), second deletes; never deletes silently while caret is merely adjacent | E |
| EC-SEL-04 | `Backspace` at start of a paragraph after an atom | Selects the atom and deletes nothing | E |
| EC-SEL-05 | `Ctrl+End` / `Ctrl+Home` in a huge doc | Caret lands at the true end/start; typing goes into the last/first block | E,B |
| EC-SEL-06 | `Mod-a` once / twice / thrice | 1: current block text · 2: all text in container · 3: whole document (block range) | E |
| EC-SEL-07 | Triple-click paragraph | Selects the block's text only (not the next block) | E |
| EC-SEL-08 | Shift+click across blocks / columns / table cells | Text range or CellSelection per context; never a selection that splits a table row: a text range with one end in a table takes the whole table | E |
| EC-SEL-09 | Selection anchored in a block that remote/AI deletes | Selection maps to nearest valid position; bubble menu closes | U,E |
| EC-SEL-10 | Selection spanning a closed toggle | Includes hidden content in operations; visual selection shows toggle outline; copy includes content | E |
| EC-SEL-11 | Block selection (handle click) then typing a character | Selection collapses into the block (start): no data loss; `Esc` clears; outside click clears | E |
| EC-SEL-12 | Multi-block selection + Delete/Backspace/Cut | Deletes all selected blocks as ONE undo step; caret lands in the block after (or before if last) | E |
| EC-SEL-13 | Selection inside nested list/column then `Mod-Shift-↑` | Moves the *innermost* block that has siblings; at the edge of a container it stays | E |
| EC-SEL-14 | Caret in an empty cell + arrow keys | Moves cell-to-cell at edges, leaves the table at first/last cell edges | E |
| EC-SEL-15 | Selection preserved when focus moves into toolbar/popover | Highlight stays visible (custom decoration); formatting applies to original range | E |
| EC-SEL-16 | Selection across an inline atom (emoji/mention/date/math) | Treated as one unit; delete removes whole atom; copy preserves node | U,E |
| EC-SEL-17 | Mixed-direction selection | Selection rectangles correct (they cover exactly the selected glyphs, inside the page); Shift+Arrow is the browser's: one character per press in the block's reading direction (Right in a left-to-right block, Left in a right-to-left one), also across a run of the other script; Chromium extends logically, not visually (`tests/e2e/selection-mixed.spec.ts`) | E,V |
| EC-SEL-18 | Programmatic `focus("end")` before editor ready / after destroy | Queued until ready / no-op with no throw | U |
| EC-SEL-19 | Selection when `documentKey` changes | Reset to start of new doc (or `autofocus` rule); no stale positions | U |
| EC-SEL-20 | Caret visibility behind sticky host header / mobile toolbar | `scrollMargin` (top/bottom) honored; caret never hidden | E,M |
| EC-SEL-21 | A key pressed right after the browser moved the caret (End, a click), before `selectionchange` arrives | The key acts where the caret is seen: End then Enter opens a line after the text, and a key within 20 ms of the focus is not undone (`nativeCaretEvents`) |

## 2. Typing, input rules & IME

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-INP-01 | Markdown rule fires (`# `) then `Backspace` | Reverts to the typed text (undo of rule), not delete a char | U,E |
| EC-INP-02 | `---` / `` ``` `` inside a code block, inline code, math, or link | Rule does **not** fire | U |
| EC-INP-03 | `**bold**` typed with existing bold around | Toggle semantics correct; no nested duplicate marks | U |
| EC-INP-04 | `$5 and $10` | No inline-math conversion (currency guard); `$x$` converts; `$ x$` / `$x $` don't | U |
| EC-INP-05 | `~~strike~~` vs `~sub~` vs `~/path/~` | `~~` → strike; single `~` → subscript only when enabled and not a path-like token | U |
| EC-INP-06 | `_snake_case_word` / `2*3*4` | No italic mid-word for `_`; `*` between digits not italic | U |
| EC-INP-07 | `1.` list rule on text like `2024.` or `1.5 million` | Only fires at block start with `N. ` followed by space; `1.5` never | U |
| EC-INP-08 | IME composition (Chinese/Japanese/Korean pinyin, Arabic/Persian keyboards) | No rule/trigger/typography fires mid-composition; rules evaluated on `compositionend`; no cursor jump | E,M |
| EC-INP-09 | Slash/mention/emoji trigger typed during composition | Ignored until composition ends; menu opens only if trigger still valid | E |
| EC-INP-10 | Autocorrect/predictive text replaces a word (iOS/Android) | Transactions stay consistent; suggestions don't break marks/links; no duplicate text | M |
| EC-INP-11 | Android Gboard: `Enter` inside React NodeView content (callout, table cell, caption) | Handled via `handleMobileEnter`-style fix; one paragraph split, caret in new block | M,E |
| EC-INP-12 | Typing at link end / before link start / inside link | End: leaves link; inside: extends; start: outside (non-inclusive) | U |
| EC-INP-13 | Typing at the boundary of code/comment/bold marks | Per mark inclusivity table (`schema.md §5`); stored marks respected | U |
| EC-INP-14 | `Shift+Enter` in heading/list/table cell/code block | Hard break (not in code: literal newline); heading keeps hard break | U |
| EC-INP-15 | `Enter` at start/middle/end of a heading | Start: inserts an empty **paragraph above** and keeps the caret in the heading · End: new **paragraph below** · Middle: first half stays a heading, second half becomes a paragraph (setting `headingSplit:"paragraph"\|"same"`) | U |
| EC-INP-16 | Very fast typing (1k chars/s via test driver) / key-repeat | No dropped characters; p95 budget respected | E,B |
| EC-INP-17 | Dictation / voice input inserts large chunk | Single transaction; rules not retro-fired on dictated text | M |
| EC-INP-18 | Emoji keyboard / ZWJ sequences / skin tones / flags | Grapheme clusters never split by Backspace/selection; counts use `Intl.Segmenter` | U,E |
| EC-INP-19 | Typography: `"` in English vs French vs Arabic text | Locale rule-set: «…» fr, “…” en, none-replace in unsupported locale; never English quotes inside Arabic | U |
| EC-INP-20 | Typing `/` at the end of a URL (`a/b`) or mid-word | No slash menu (needs start/whitespace) | U |
| EC-INP-21 | `Tab` key in each context | By context (list sink · table cell · code indent · paragraph indent · else focus-next); `Esc` then `Tab` escapes | E |
| EC-INP-22 | Hardware-keyboard shortcuts on non-Latin layouts (Arabic/Russian keyboard) | Shortcuts match by **physical key code** fallback (`KeyB`) when layout lacks the Latin letter | E |
| EC-INP-23 | `Mod-z` on IME composition | Does not undo mid-composition | M |
| EC-INP-24 | `beforeinput` `historyUndo/historyRedo` (iOS toolbar/shake, Android) | Mapped to editor undo/redo | M |
| EC-INP-25 | Spellcheck underline vs our decorations | Decorations don't remove native spellcheck; `spellcheck` follows block `lang` | E |
| EC-INP-26 | `:name:` or `insertEmoji` before the emoji catalog chunk has loaded | An opening `:` fetches the catalog; `insertEmoji` with a well-formed name inserts when it arrives; an unknown name stays text | U |

## 3. Lists

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LST-01 | `Enter` on empty list item (top-level / nested / last) | Top-level: exits list to paragraph. Nested: lifts one level. Matches TipTap list-kit semantics | U,E |
| EC-LST-02 | `Backspace` at start of item (first / middle / nested / with children) | First: lifts to paragraph; middle: joins into previous item; nested: lifts; children re-parent sensibly (no orphan loss) | U |
| EC-LST-03 | `Tab` beyond `maxDepth` (8) | No-op with a11y announcement "Maximum nesting reached" | U |
| EC-LST-04 | Convert bullet↔ordered↔task for a selection spanning several items & nested levels | All selected items convert; unselected siblings keep type (list splits correctly) | U |
| EC-LST-05 | Ordered list `start=5`; delete first item | Numbering continues from `start` semantics documented; `restart numbering` command | U |
| EC-LST-06 | Paste list from Docs/Word with `aria-level` flat structure | Rebuilt as nested lists (cleaner rule) | U |
| EC-LST-07 | List items containing code block / image / table / toggle | Allowed (`block*` after first paragraph); indent/outdent keep structure; drag moves whole item | E |
| EC-LST-08 | Task item checkbox: click, keyboard (`Mod-Enter`/`Space` on checkbox), read-only `checkOnly` | Toggles `checked`; one undo step; announces state; works in `checkOnly` mode without allowing edits | E |
| EC-LST-09 | Completed-task styling in RTL & dark | Strike + dim tokens; the text stays readable | V |
| EC-LST-10 | List inside callout/toggle/quote/table cell/column | Works; `Backspace` at start lifts out of list before unwrapping container | E |
| EC-LST-11 | Markers in RTL & Arabic-Indic numerals | Markers at inline-start; `numerals:"arab"` uses `@counter-style` without rewriting text | V |
| EC-LST-12 | 10k-item list | Within L-tier budget; `Tab` on item O(1)-ish (no whole-list re-render) | B |
| EC-LST-13 | Tick a task box when the editor refuses the change (locked block, mode, filter) | The box goes back to what the document says: never a ticked box beside plain text, never struck text beside an empty box | U |
| EC-LST-14 | `Enter` over a selection that starts in a list item and ends in another block | The selection is deleted and what is left splits into two items (one undo step); a new task is not done; never an exception (the split used to run where the deletion had removed the item) | U |

## 4. Containers: toggle, callout, quote, columns, divider

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-CON-01 | Toggle: `Enter` in summary | Opens and moves caret into body (creating first paragraph if empty) | E |
| EC-CON-02 | Toggle: `Backspace` on empty summary with empty body | Converts to paragraph; with body content: lifts content out after summary | U |
| EC-CON-03 | Closed toggle + caret navigation (`↓` from summary) | Skips hidden content, lands on next visible block; `→`(LTR)/`←`(RTL) at the end of the summary does not open it | E |
| EC-CON-04 | Find/anchor/comment/AI action targets a block inside a closed toggle | Ancestors auto-open (view state), restored on close if opened by system | E |
| EC-CON-05 | Toggle open state per viewer vs persisted | Default per-viewer (not in doc, no undo steps, no collab churn); `persist:true` stores `open` | U |
| EC-CON-06 | Toggle heading appears in outline/TOC | Included at its `level`; closed state ignored | U |
| EC-CON-07 | Callout: `Enter` on empty last paragraph | Exits the callout (new paragraph after); `Backspace` at start of first paragraph unwraps one level | U,E |
| EC-CON-08 | Callout nested depth | Max nest depth (container depth ≤ 3 default); deeper paste flattened + issue | U |
| EC-CON-09 | Empty callout / empty quote / empty toggle body | Each container always keeps ≥ 1 paragraph (schema `block+`/normalizer); placeholder visible | U |
| EC-CON-10 | Blockquote variants & `cite` | Round-trip HTML/JSON; markdown: `>` + `— cite` line (documented loss of variant) | U |
| EC-CON-11 | Columns: drag divider to < min width / beyond neighbors | Clamped at 15 %; widths normalized; keyboard resize with arrows | E |
| EC-CON-12 | Columns on narrow container | Stack vertically (container query), source order preserved; drag still possible | E,V |
| EC-CON-13 | Delete the second-to-last column | Remaining column unwraps into plain blocks (single column is invalid) | U |
| EC-CON-14 | Drop a block into an existing column / between columns / into itself | Valid targets only; dropping into itself/descendants disallowed (indicator hidden) | E |
| EC-CON-15 | Divider variants, selection, `Backspace` | Atom rules (EC-SEL-03); variant persists | U |
| EC-CON-16 | Page break in read-only/print | `break-after: page`; hidden in non-document layouts but preserved in JSON | E,V |

## 5. Tables

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-TBL-01 | Column resize in RTL | Dragging the border resizes the correct column in the correct direction; same API as LTR | E |
| EC-TBL-02 | Resize with colspan cells / min width / table `fit` layout | Respects spans; min 48 px; `fit` redistributes proportionally; no table overflow beyond container unless `fixed` | E |
| EC-TBL-03 | Insert row/col before/after in merged regions | Spans expand/duplicate per prosemirror-tables semantics; no corrupt table (`fixTables` runs) | U |
| EC-TBL-04 | Delete last remaining row/column | Deletes the table (with undo); never leaves a 0-row table | U |
| EC-TBL-05 | Merge/split cells containing blocks (lists, images) | Content concatenated in order; split restores empty cells; undo exact | U |
| EC-TBL-06 | Tables inside table cells | **Disallowed by schema** (cell content excludes `table`); paste flattens inner table into text/rows with message | U |
| EC-TBL-07 | `Tab` in last cell | Adds a row (if enabled) and focuses its first cell; `Shift-Tab` in first cell leaves table backwards | E |
| EC-TBL-08 | Paste from Sheets/Excel/Docs/Notion/HTML tables (with colspan/rowspan/`data-sheets-*`) | Faithful structure; numbers stay text; TSV text detection offers "Insert as table" | U,E |
| EC-TBL-09 | Paste a table into a cell / into selection of cells | Into CellSelection: fill cells from top-left; into a cell: inline text of first rows + notification; never nested table | U |
| EC-TBL-10 | Row/column drag-reorder with merged cells | Only allowed when move doesn't split spans (prosemirror-tables `moveTableRow/Column` rules); otherwise the drop is refused | E |
| EC-TBL-11 | Header row/column toggle with merged cells | Header cells converted consistently; spans preserved | U |
| EC-TBL-12 | Cell background tokens in dark mode | Token resolves to dark variants; custom hex shown as-is with auto text contrast hint | V |
| EC-TBL-13 | Huge table (5,000 cells) / paste of 20k cells | Limit message; chunked insertion for ≤ limit; scroll perf within budget | B |
| EC-TBL-14 | Table in columns / toggle (closed) / callout / list item | Allowed in all containers except cells; horizontal scroll wrapper per table; closed toggle hides it (no layout cost) | E |
| EC-TBL-15 | Sticky header + horizontal scroll + RTL | Sticky works; scroll starts at inline-start; edge shadows mirrored | V |
| EC-TBL-16 | Print/PDF of wide tables | `fit` layout in print, `break-inside: avoid` rows, repeated header row | V |
| EC-TBL-17 | Concurrent structural edits (collab): A adds column while B edits cell | Converges (fuzz); `fixTables` repairs; no lost cell content | P |
| EC-TBL-18 | Copy a CellSelection → paste in another app and back | HTML table + TSV `text/plain`; round-trips structure | E |
| EC-TBL-19 | Table markdown export: complex vs simple | Simple → GFM; complex → HTML fallback; documented loss matrix test | U |
| EC-TBL-20 | Keyboard-only table operations | Insert/delete/move via shortcuts & menu; resize via keyboard (`Alt+←/→`) | E |
| EC-TBL-21 | Row/column operations by index (grips, "+" handles, keyboard) share one command path | `selectTableLine` / `moveTableLine` / `insertTableLines` / `trimTableLines` + `moveRowUp/Down`, `moveColumnBefore/After`: each exactly ONE undo step; bad index/position returns `false`; counts clamp at 50; trim removes only EMPTY trailing lines and never the last line | U |
| EC-TBL-22 | Row and column grips (hover/selection), drag to reorder, RTL mirrored | Grip per row (inline start) and column (above) aligned to the measured grid; a drag past 4 px reorders in one undo step, `Esc` cancels without leaving the block; table tools stay out of the grips' way; axe clean light/dark/en/ar | E |
| EC-TBL-23 | Cell colors: grip menu swatches, toolbar "Cell color" button, header column toggle, delete line | Color applies to every selected cell (rich text intact); toolbar stays while the color menu holds focus; focus returns to the cell | E |
| EC-TBL-24 | "+" handles at the end of each axis: click adds one, drag outward adds N (live ghost), drag back removes only empty lines | One drag = one transaction/undo step; announced via the live region; `table.trimBlocked` when the line has content | E |
| EC-TBL-25 | Keyboard moves: `Mod-Alt-Shift-Arrow` moves the row/column holding the caret | Same command as the grip; selection follows the line | E |
| EC-TBL-26 | Merge/split cells and bold/italic/marks inside cells | Marks survive merge and split; toolbar merge/split enabled by the cell selection (keyboard: `Shift+Arrow` across a border) | E |
| EC-TBL-27 | The table UI is switchable per editor (`features.table.{grips,reorder,addHandles,colors}`) | With `grips:false, addHandles:false` no grip or handle is rendered; commands and keyboard still work | E |

## 6. Media & uploads

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-MED-01 | Drop 10 files at once at a specific position | One placeholder per file in drop order at that position (not at caret); concurrency limit 3; progress each; single undo step for the insertion batch | E |
| EC-MED-02 | Paste screenshot from clipboard | Named `image.png`/timestamped; placeholder at caret; MIME validated by *content sniffing* (magic bytes) not only `type` | E |
| EC-MED-03 | Paste from Word/Docs containing embedded images (`file://`, blob, base64) | Base64/blob images uploaded through the pipeline; `file://` dropped with notice (inaccessible); never stores `data:` URLs by default | U,E |
| EC-MED-04 | Drop an image **URL** / drag image from another tab | Fetch-free: creates image node with that URL (policy-checked) unless `rehost:true` (hook uploads copy) | E |
| EC-MED-05 | Unsupported type / zero-byte / over-limit | Rejected before upload; `upload:error{code:E_UPLOAD_REJECTED, reason}`; toast; no placeholder left | U |
| EC-MED-06 | File name edge cases (RTL/Arabic names, emoji, `..`, very long, no extension, duplicates) | Sanitized **for the storage key** only; display name preserved (NFC, bidi-isolated); extension derived from MIME if missing | U |
| EC-MED-07 | EXIF orientation / HEIC (iOS gives JPEG typically) / animated GIF/WebP / large dimensions | `beforeUpload` default: auto-orient (`createImageBitmap(imageOrientation:"from-image")`), keep animations (no re-encode), optional max-dimension downscale | U,M |
| EC-MED-08 | SVG upload | Allowed only as image via `<img>` (no inline); optional sanitizer hook; never executes scripts | U |
| EC-MED-09 | Network failure mid-upload / offline at start | Placeholder shows Retry; offline: "Waiting for connection" + auto-resume on `online`; file kept in memory | E |
| EC-MED-10 | Pre-signed URL expired (403) | Auto re-sign **once** transparently; second failure → error state | U |
| EC-MED-11 | User deletes the placeholder / undoes insertion while uploading | Upload aborted; blob revoked; uploaded object GC'd by host policy | E |
| EC-MED-12 | Redo after undo of a completed upload | Restores the node with its final `src` (no re-upload) | U |
| EC-MED-13 | Cut/paste or drag a block **while uploading** | `uploadId` travels with the node; manager updates the node wherever it now is | E |
| EC-MED-14 | Copy a placeholder / duplicate block while uploading | Copy strips `uploadId` & becomes an "interrupted" placeholder (never two nodes bound to one upload) | U |
| EC-MED-15 | Document autosaved while a placeholder exists; another session loads it | Placeholder with `uploadId` but no live upload ⇒ rendered as **Interrupted** (Retry = pick file again, Remove); never an infinite spinner | E |
| EC-MED-16 | Page closed / route change with uploads in flight | `beforeunload` guard + `useUnsavedGuard`; unmount aborts; `documentKey` change aborts & emits `upload:abort` | E |
| EC-MED-17 | Swap blob URL → final URL without flicker | Preload final URL off-DOM; swap on `load`; revoke blob after swap; reserved aspect-ratio throughout | E |
| EC-MED-18 | CDN eventual consistency (404 right after upload) | Retry load with backoff up to ~8 s before showing broken state. A picture that never loads keeps a calm box: a drawn mark, its alternative text or file name, one line ("This picture didn’t load") and "Try again"; the node is never removed. | U |
| EC-MED-19 | Private bucket: signed GET expiry while page open | `resolveUrl` refresh before expiry (TTL-aware) and on `error`; no broken-image flash | U |
| EC-MED-20 | Resize: Shift = free ratio; min/max; alignment `full`; resizing in RTL; touch pinch | Direction-aware; clamped 5–100 %; persisted as `%`; keyboard arrows; pinch on touch | E |
| EC-MED-21 | Alt text policy (`requireAlt`) | Prompt on insert; empty alt allowed only via "decorative" toggle; a11y lint warning in status bar | E |
| EC-MED-22 | Caption editing with IME; empty caption hidden/shown | Rich caption works with composition; empty caption collapses unless focused/`showCaption` | E |
| EC-MED-23 | Video: autoplay policies, muted requirement, `playsinline` on iOS, poster, huge files | Autoplay only if muted+user setting; `playsinline`; preload `metadata`; no autoplay in read-only embeds by default | E,M |
| EC-MED-24 | Audio recorder / audio with unknown duration | Native controls; duration optional | E |
| EC-MED-25 | File block: size/name formatting in locale; download attr cross-origin | `Intl` byte units; `download` ignored cross-origin → open in new tab with `Content-Disposition` hint | U |
| EC-MED-26 | Upload into table cell / comment editor / callout / toggle | Same pipeline; placeholder sizes within cell; comment preset restricts kinds by config | E |
| EC-MED-27 | Many images (1k) in doc | `loading="lazy"`, reserved boxes, scroll budget; decode concurrency | B |
| EC-MED-28 | Duplicate upload of identical file (hash) | Optional client hash dedupe hook (`beforeUpload` may return existing URL) | U |
| EC-MED-29 | Upload in read-only/commentOnly mode | Disabled, no drop-zone highlight, no placeholder | E |
| EC-MED-30 | Paste image into code block / math block | Inserted after the block (not inside); message | U |
| EC-MED-31 | Play an audio block in the editor (any browser, either direction, light or dark) | The editor's own player: one round play/pause button that names its next action, a scrubber in the accent, the time; leaving the block or deleting it stops the sound; static renderings get the same player (EC-MED-33); in RTL the thumb and fill run from the right and the arrow keys follow the screen; while playing, thumb and time are painted every frame from `currentTime` | U,E |
| EC-MED-32 | A file card in either direction; a long name on a phone | The name sits beside its icon at the start side, the size at the far end; a long name gives way in the middle so its extension stays in sight | E |
| EC-MED-33 | Audio in a static rendering (a published page), either direction | `enhanceAudio` gives it the editor's player (play, position, time, labeled); the server's native controls stay the no-script fallback | U |
| EC-MED-34 | An audio block drawn before the player chunk has loaded | An empty player row holds its place (no native controls flash); the player fills it when the chunk arrives; offline, the native controls come back | U |
| EC-MED-35 | Media fails for good before the error box chunk has loaded | The box is drawn when the chunk arrives if the media is still broken; media that loads again first never gets one; a document that loads fine never fetches it | U |

## 7. Embeds & bookmarks

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-EMB-01 | URL normalization: `youtu.be`, shorts, `?t=`/`start=`, playlists, `m.youtube`, Vimeo private hash, Loom share, Figma node ids, Spotify types | Provider table maps to canonical embed URL with params preserved; unit table of 60+ URLs | U |
| EC-EMB-02 | Twitch needs `parent=<host>` | Added from `location.hostname` (multiple parents supported, incl. Expo DOM origin): explicit test | U |
| EC-EMB-03 | Provider not allow-listed / `http:` on `https:` page / X-Frame-Options blocked | Falls back to bookmark card/link; never renders an arbitrary iframe | U,E |
| EC-EMB-04 | Iframe steals pointer events while dragging/resizing/scrolling the page | Transparent shield overlay during drag/resize; `pointer-events:none` until focused (click to interact option) | E |
| EC-EMB-05 | Keyboard focus enters an iframe | `Esc`/documented key returns focus to the block; iframe has `title`; not a keyboard trap (WCAG) | E |
| EC-EMB-06 | Privacy: third-party load before consent | `clickToLoad` option (placeholder + thumbnail); `referrerpolicy`; `allow` minimal | U |
| EC-EMB-07 | SSR/static `<Content>` | Renders iframe with `loading=lazy` + `<noscript>` link, or link card per policy | U |
| EC-EMB-08 | Bookmark resolver failure/timeout/404/non-HTML (PDF/image) | Card with domain + URL; "Retry"; image/PDF URLs offer "Convert to image/file" | U |
| EC-EMB-09 | OG data hostile (huge image, script in title, relative favicon, `javascript:`) | Text escaped (DOM APIs), image via `<img>` w/ size limits, relative URLs resolved, protocols validated | U |
| EC-EMB-10 | SSRF through host resolver | Library docs + reference resolver block private IPs/metadata endpoints/redirect chains; test in reference impl | U |
| EC-EMB-11 | Paste a URL alone | Inline menu: *Link · Bookmark · Embed* (default per setting); `Esc` keeps plain URL | E |
| EC-EMB-12 | Embed aspect ratio unknown | Provider defaults (16:9, map 4:3…) stored in `aspectRatio`; resize keeps ratio | U |
| EC-EMB-13 | Dark mode embeds (Twitter/Spotify theme params) | Theme param added when provider supports it; otherwise neutral frame | V |
| EC-EMB-14 | An embed that has not loaded yet, is offline, timed out, or is refused by the page's CSP `frame-src` | A soft card in the note's colors and type (site name, address) with a quiet shimmer stands in until `load`; the frame is never shown before it loads (no white error page in dark themes); offline, failed and refused each say so in one line with "Open on {site}", plus "Try again" except when refused; back online it reloads by itself | U,V |
| EC-EMB-15 | A host page's CSP `frame-src` and the providers drift apart | Each provider names the sources its iframes load from; `embedFrameSources()` returns exactly those (YouTube only from `youtube-nocookie.com` with `noCookie`), so a host builds its policy from the table; a test resolves every provider and checks the list covers them with nothing extra. Iframes are sandboxed with `allow-scripts allow-same-origin allow-popups allow-presentation` and `referrerpolicy=strict-origin-when-cross-origin` | U |
| EC-EMB-16 | An embed drawn before the embed view chunk has loaded | The figure `renderHTML` draws stands in; its frame waits (no `load` goes unseen) and the view takes it over in place when the chunk arrives | U |

## 8. Links

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LNK-01 | Autolink: trailing punctuation `.,;:!?)`, parentheses balance, `www.`, emails, IP/localhost/ports, IDN & RTL domains | Typing a space links the URL/www/e-mail/localhost/IPv4/IDN/RTL token before it (own undo step); trailing punctuation and unbalanced closers excluded; matrix of 32 strings in `autolink.test.ts` | U |
| EC-LNK-02 | `javascript:`, `data:`, `vbscript:`, mixed case, whitespace/control-char/entity-obfuscated, `java\nscript:` | All rejected by `urlPolicy` at input, paste, import, and render time (defense in depth) | U |
| EC-LNK-03 | Homograph / punycode lookalikes | Link popover shows the decoded host + warning chip for mixed-script hosts | U |
| EC-LNK-04 | `target=_blank` policy | `rel="noopener noreferrer"` always; `nofollow ugc` optional for user content | U |
| EC-LNK-05 | Click in edit vs read-only; Cmd/Ctrl-click; middle click; touch tap | Edit: popover; modifier-click opens; read-only: opens (or `hooks.onLinkClick` for SPA routing) | E |
| EC-LNK-06 | Edit link with collapsed caret inside it | Edits the whole link range (text + URL) | U |
| EC-LNK-07 | Remove link from part of a link | Splits into two links (same attrs) | U |
| EC-LNK-08 | Paste URL over selected text / paste link with title | Wraps selection in link; HTML link text preserved | U |
| EC-LNK-09 | Internal `#block-id` links, relative URLs | Scroll+flash (opens ancestors); relative resolved via `resolveHref` hook | E |
| EC-LNK-10 | Very long URL | `overflow-wrap:anywhere`; no horizontal scroll; popover truncates middle | V |
| EC-LNK-11 | Link + code/bold/highlight combos; link inside heading/table/list | Mark order stable; export/markdown nesting correct | U |
| EC-LNK-12 | Popover near viewport edge / inside table cell / RTL | Flips/shifts; logical alignment | E,V |

## 9. Marks, colors, fonts

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-MRK-01 | Toggle mark on collapsed selection (stored marks) and at word boundary | Applies to next typed text; cleared on selection move | U |
| EC-MRK-02 | Toggle on mixed range (half bold) | If any part not bold → make all bold; else remove (Docs/Notion semantics) | U |
| EC-MRK-03 | Mark exclusivity: code vs others; sub vs sup; link inside code | Per `schema.md §5`; commands disable conflicting buttons (`can()`) | U |
| EC-MRK-04 | Clear formatting on selection incl. block attrs (color/align) | Marks removed; block attrs optionally (`clearBlockFormatting`); links preserved unless chosen | U |
| EC-MRK-05 | Color tokens vs custom hex in dark mode | Tokens adapt; custom hex untouched but contrast hint on bg change | V |
| EC-MRK-06 | Paste text with inline colors (web: white bg / black fg / theme colors) | Neutral/near-default colors dropped; others mapped to nearest token (ΔE) or kept as hex per `pasteColors` | U |
| EC-MRK-07 | Paste font sizes/families (`11pt Calibri`) | Mapped to size scale / allowed families else dropped (`pasteFonts: drop\|map\|keep`) | U |
| EC-MRK-08 | Marks over atoms (emoji/mention) and across blocks | Only applicable marks apply; no schema violation | U |
| EC-MRK-09 | Highlight over link/code | Allowed; visual stacking tokens | V |
| EC-MRK-10 | Italic in Arabic | Emphasis style replacement (no synthetic slant) | V |
| EC-MRK-11 | Font family unknown/removed/custom font not loaded | Falls back via stack; layout stable (`size-adjust` metrics); no FOIT on text | V |
| EC-MRK-12 | Font size min/max & scale tokens in headings | Clamped; headings keep relative scale | U |

## 10. Paste pipeline

Ordered stages (first that handles wins; each overridable via `hooks`): **1** files → **2** editor-native (`application/x-muharrir+json`, then Muharrir HTML) → **3** VS Code (`vscode-editor-data` ⇒ code block with language) → **4** markdown detection (heuristics: ≥ 2 distinct markdown signals) → **5** HTML (source-specific cleaners) → **6** plain text.

| ID | Source / scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-PST-01 | **Google Docs** (`<b id="docs-internal-guid-…">` wrapper, `font-weight:700` spans for bold, `aria-level` flat lists) | Wrapper unwrapped; bold/italic/underline from styles; lists nested by `aria-level`; headings from `<hN>`/styles; images via pipeline; the trailing `Apple-interchange-newline` break leaves no empty line | U |
| EC-PST-02 | **MS Word** (`mso-*`, `<o:p>`, conditional comments, `MsoListParagraph` + `mso-list`) | Conditional comments/XML stripped; list paragraphs rebuilt into lists; table cells cleaned | U |
| EC-PST-03 | **Notion/Confluence/GitHub/Slack/Teams/Gmail/Outlook** HTML | Source cleaners map their toggles/callouts/emoji `<img alt>`/quotes/mentions; unknown wrappers (`div` soup) → paragraphs; quoted email blocks → blockquote | U |
| EC-PST-04 | **Excel/Sheets** (`data-sheets-*`, styles, image+html clipboard) | Prefer table HTML over the screenshot image; TSV-only text offers "Insert as table" | U,E |
| EC-PST-05 | **Web pages**: `<style>`, `<script>`, tracking pixels, `<picture>`/`srcset`, lazy `data-src`, `<figure>`, inline colors | Scripts/styles dropped (schema allow-list); best image source chosen (largest `srcset`/`<picture>` candidate without art direction; a lazy placeholder never reaches the upload pipeline); figure → image+caption | U |
| EC-PST-06 | **VS Code / IDE** copy | Code block with language from metadata; indentation preserved; no highlighting spans | U |
| EC-PST-07 | **Markdown text** (with/without trailing HTML) | Detected → parsed to blocks (`markdown.paste:"auto"\|"ask"\|"never"`); `Mod-Shift-v` pastes literal text | U,E |
| EC-PST-08 | Plain text: single newlines vs blank lines vs tabs | Blank line = new paragraph; single newline = hard break (`pasteLineBreaks:"break"\|"paragraph"`); tabs preserved/in code; TSV → table offer | U |
| EC-PST-09 | URL only / URL list (`text/uri-list`) | Single → EC-EMB-11 menu; multiple → bullet list of links | U |
| EC-PST-10 | Paste into code block / inline code / math | Plain text only | U |
| EC-PST-11 | Paste block content into a table cell / list item / heading / caption | Context-aware: cell → blocks allowed; heading/caption → inline only (blocks flattened to text with spaces) | U |
| EC-PST-12 | Paste over a selection / over an atom selection / over multi-block selection | Replaces; atom selection replaced by pasted block; undo single step | U |
| EC-PST-13 | Paste same-document blocks (internal JSON) | New IDs; comments/uploadIds stripped; selection ends after pasted content | U |
| EC-PST-14 | Paste with `rtl`/`dir` attributes or Arabic text into LTR doc | Maps to `dir` attr (or `auto`); never force-flips the whole doc | U |
| EC-PST-15 | 5–50 MB paste / pathological HTML (100k nested `div`s) | Size guard + confirm; depth/size limited parsing; never freezes UI > 100 ms per chunk | B |
| EC-PST-16 | Paste during IME composition / in read-only / commentOnly | Ignored (composition) / blocked with message | E |
| EC-PST-17 | Mobile: iOS "Paste" permission prompt on programmatic clipboard read; paste menu | We rely on native `paste` events (no programmatic `navigator.clipboard.read()` on tap) | M |
| EC-PST-18 | HTML with `<meta charset>`/`<!--StartFragment-->` wrappers, BOM, NBSP, zero-width chars | Wrappers stripped; NBSP→space (except in code); ZWJ/ZWNJ preserved (Arabic/Persian/emoji) | U |
| EC-PST-19 | Pasted content depth/size exceeds limits | Flattened/truncated with issue event & toast | U |
| EC-PST-20 | `hooks.transformPastedHTML/Text/Slice` ordering & errors | Pipeline order documented; a throwing hook is isolated (`onError`), default pipeline continues | U |
| EC-PST-21 | Copy a formatted word inside the editor, paste it elsewhere in the same editor | Marks (bold, link, …) survive: bare inline slices are normalized inside a paragraph, never as loose text | U |
| EC-PST-22 | HTML paste arrives before the lazy cleaner chunk has loaded | `handledBy: "deferred"`; the paste lands cleaned when the chunk arrives (hooks and policy not asked twice); the chunk is fetched when the page is idle | U |

## 11. Copy, cut, drag & drop

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-CPY-01 | Copy multi-block / table cells / code / closed toggles | `text/html` (clean), `application/x-muharrir+json` (lossless), `text/plain` (markdown-ish); closed toggle content included | U,E |
| EC-CPY-02 | Copy mention/date/emoji/math/comment-marked text | Nodes preserved in Muharrir mime; plain text readable; comment marks stripped outside same doc | U |
| EC-CPY-03 | "Copy as Markdown/HTML/JSON" actions | Respect documented loss matrix (`schema.md §7`); clipboard API fallback `execCommand` | E |
| EC-CPY-04 | Cut then paste elsewhere / cut a block with an in-flight upload | Same as drag-move: `uploadId` travels; IDs preserved for *moves*, regenerated for *copies* | U |
| EC-DND-01 | Drag block by handle (mouse) / long-press (touch) / pen | Ghost, drop indicator, auto-scroll; same logic for all pointers | E,M |
| EC-DND-02 | Drag a list item with children / a toggle with body / a column | Moves the whole subtree; indicator shows valid containers only | E |
| EC-DND-03 | Drop into itself/descendant; drop where schema disallows (table in cell) | Indicator hidden; drop ignored | U,E |
| EC-DND-04 | `Esc` / right-click / window blur / lost pointer capture during drag | Drag canceled cleanly; state reset; no stuck ghost | E |
| EC-DND-05 | Auto-scroll in nested scroll containers / page scroll / virtual keyboard open | Scrolls the nearest scrollable ancestor; speed ramps; stops at edges | E |
| EC-DND-06 | Drag text selection within doc (move) / with Alt/Ctrl (copy) / out to another app | Native PM behavior preserved; `data-dragging` visuals; drop into code/read-only handled | E |
| EC-DND-07 | Drop files onto a block / between blocks / onto table cell / outside editor | Position from drop coords → nearest valid gap; outside editor ignored (no browser navigation to the file) | E |
| EC-DND-08 | Two editors on one page: drag between them | Default: not allowed for block handles (no cross-editor move); text/files drop uses paste pipeline (copy semantics); `crossEditorDrag:true` opt-in | E |
| EC-DND-09 | Drag in RTL; handle on the right; indicator geometry | Mirrored correctly; tested with screenshots | E,V |
| EC-DND-10 | Drag during remote edits / AI streaming | Drop position mapped through steps; if target disappeared → cancel with message | E |
| EC-DND-11 | Keyboard move (`Mod-Shift-↑/↓`) across container edges | Per EC-SEL-13; announces new position via live region | E |
| EC-DND-12 | Drag a database row/card vs block drag | Database pointer engine isolated (`stopEvent`), no accidental block drag | E |
| EC-DND-20 | Drop list items where only a list fits (above a heading, between paragraphs) | The items start a new list of their kind in ONE undo step (`blocks.moveWrapped`); a list left with no item goes with them | A |
| EC-HND-01 | Block handle beside headings, quotes, task items and empty lines | Centered on the first line of text, at the block's start edge (for a list item: left of its marker); follows scroll | A |
| EC-HND-02 | Hover on the paragraph inside a list item | The handle belongs to the item (and what is nested in it), not the paragraph; a later paragraph of the same item stays itself | A |
| EC-HND-03 | Touch screen (coarse pointer), any block on a narrow page | No handle beside the text: it lives in the docked toolbar and acts on the caret's block (the whole table from a cell). A tap opens the block menu, a drag moves the block in one undo step while the page stays put | E |
| EC-HND-04 | Pointer on the line, in its gutter, past its end, or in the air between two blocks | The handle stays with that line (the nearer block in a gap, switching at the middle); it goes only when the pointer leaves the rows or another control covers them | A |
| EC-HND-05 | Grip menu closed with Esc, block still selected, then `Mod-/` | The block menu opens again for that block (a selected block's caret sits between blocks, not inside one) | E |
| EC-HND-06 | Pointer on any cell of a table | The handle belongs to the whole table and sits at its top start, clear of the row grips (never on the hovered row, over its grip) | A |

## 12. Undo / redo

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-UND-01 | Typing grouping | Grouped by 500 ms pauses/word boundaries; formatting/rule/commands break groups | U |
| EC-UND-02 | Undo after input rule / typography / autolink | First undo reverts the transformation, second removes text | U |
| EC-UND-03 | Undo/redo in collab mode | Only local changes (UndoManager origin); remote edits never undone | P,E |
| EC-UND-04 | Undo upload placeholder / completed upload | EC-MED-11/12 | E |
| EC-UND-05 | Undo AI commit / agent run | One step per AI commit; agent run = one group | U |
| EC-UND-06 | Undo block move/duplicate/delete/turn-into | Restores structure **and** selection; a move, a duplicate or a blocks-API edit is its own step on both sides (typing right after it is a new step) | U |
| EC-UND-07 | Undo across `setContent`/`documentKey` change | Not allowed (history reset); API doc; `keepHistory` option for programmatic reload of same doc | U |
| EC-UND-08 | History depth/memory with 10k-block doc | Cap 200 (prosemirror-history trims in batches of 20); steps store only changed ranges (Slice/StepMap), not documents | B |
| EC-UND-09 | Undo within database vs document | Focus decides which stack; documented; both announce in live region | E |
| EC-UND-10 | iOS/Android native undo UI (`historyUndo` inputs) | Mapped (EC-INP-24) | M |
| EC-UND-11 | Undo during IME composition | Ignored until composition ends | E |

## 13. Direction & bidi (see `i18n.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-BID-01 | Arabic paragraph then English paragraph (default `dir=auto`) | Each block lays out in its own direction without user action | E,V |
| EC-BID-02 | Typing the first strong char into an empty block flips direction | Caret/placeholder follow; no jump after first char; alignment follows `start` | E |
| EC-BID-03 | Numbers/punctuation/URLs/inline code inside RTL text | Correct visual order; inline code isolated and read in the direction of its own first letter (`unicode-bidi:plaintext`), so `x = -1;` keeps its semicolon last in a right-to-left page; LRM/RLM commands available | V,E |
| EC-BID-04 | Caret movement at run boundaries; `Home/End`; Shift+Arrow selection | Matches native visual movement; our keymaps don't intercept bare arrows. Blocks without a `dir` read right to left for Blink through `data-auto-dir` on the block under the caret (`direction` in CSS), so Shift+Arrow and Home/End/Cmd+Arrow match a plain `dir="auto"` editable (`bidi-caret.spec.ts`) | E |
| EC-BID-05 | Lists/tables/columns/callouts/toggles in RTL | Markers/borders/chevrons/columns/resize mirror; container `dir` honored | E,V |
| EC-BID-06 | UI RTL with LTR document and vice-versa | UI mirrors per locale; content per block | V |
| EC-BID-07 | Mention chip / date / emoji in mixed text | Chips are isolated (`bdi`-like); no scrambling of neighbors. Mention and date `unicode-bidi: plaintext`, emoji `isolate` (`bidi-blocks.spec.ts`) | V |
| EC-BID-08 | Copy RTL text to markdown/plain | Logical order preserved (no visual reordering); direction marks only if `markdown.bidiMarks` | U |
| EC-BID-09 | Slash menu/popovers in RTL at caret | Anchored at logical start; keyboard unaffected | E |
| EC-BID-10 | Windows `Ctrl+Shift` direction toggle (native) | Not intercepted; the document does not change | M |
| EC-BID-12 | A line with no letter yet (empty, `/`, `@`, `:`, `-`, `(`, `#`, digits, a chip alone) in a page of either direction | It follows the text before it (through lists, code and empty blocks; not from one table cell or column to the next), else the page: caret, placeholder and open menu are on that side; the first letter decides. A line of a block with Shift+Enter follows the block's other lines when they agree. The editor's DOM carries `data-auto-dir` and `data-auto-lines`, never a `dir`, never the stored document | U,E |
| EC-BID-13 | A list or an item in the other script of the page (Arabic in a left-to-right page and the reverse) | Marker or task box and indent are on the side the item's own first line starts; nested lists and mixed lists too; a `dir` on the list or the text is honored | U,E |

## 14. Scripts, fonts, locale

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LOC-01 | Webfont loading (FOUT) with fallback metrics | `size-adjust`/`ascent-override` in `@font-face` snippet; no layout jump; `font-display: swap` | V |
| EC-LOC-02 | CJK: `lang` required for Han glyph variants; line breaking `keep-all`; no italics | `lang` on root/blocks; options documented | V |
| EC-LOC-03 | Thai/Khmer (no spaces) word count & wrapping | `Intl.Segmenter`; `word-break: normal`/`overflow-wrap:anywhere` | U |
| EC-LOC-04 | Arabic letter-spacing (must be 0), tashkeel, kashida justification | Tokens ensure 0; justify mode documented per browser | V |
| EC-LOC-05 | Locale switch at runtime | UI strings update without remount/loss; document unchanged; menus re-sorted by locale | E |
| EC-LOC-06 | Missing translation key | Dev: `E_I18N_MISSING`; prod: English fallback + one-time event | U |
| EC-LOC-07 | Pseudo-locale `en-XA` | No clipping/overlap in any component (gallery screenshots) | V |
| EC-LOC-08 | Numerals: Western vs Arabic-Indic in counters/dates/counts | Display only; stored text unchanged. The find count and every plural `#` use the host digits too (`numerals` sets `Translator.setDigits`) with the locale grouping: "٣ من ٤٬٨٠٠" (U+066C), "3 of 4,800". | U,V |
| EC-LOC-09 | Arabic inside a code block or inline code | Letters join and keep their natural width (an Arabic-only `unicode-range` face from fonts already on the device, before the monospace stack); Latin code stays monospace; no letter-spacing | E |
| EC-LNG-01 | Parts in another language (a French quote in an Arabic page) | Block attribute `lang` (BCP-47, canonicalized, invalid dropped with an issue); rendered as the `lang` attribute (WCAG 3.1.2); Markdown reports it as a loss | U |
| EC-LNG-02 | Word count / word selection of mixed-language text | Each block segments by its own `lang` → container → document → `locale` option → runtime; block menu "Language of this part" | U |

## 15. Collaboration & sync (`collaboration.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SYN-01 | History + collab both configured | Dev assertion; production: PM history removed, `yUndo` active | U |
| EC-SYN-02 | Seed race on new document | Exactly one copy (5-client test) | P |
| EC-SYN-03 | Peer with newer `schemaVersion` | Local read-only + banner; never writes | U,E |
| EC-SYN-04 | Offline for days then reconnect with stale schema/doc | Merge (Yjs) / rebase (OT); if schema newer on server → read-only + export-your-changes | E |
| EC-SYN-05 | Permission revoked mid-session | Editor switches to `readOnly` with banner; unsent local changes offered as downloadable JSON | E |
| EC-SYN-06 | Remote delete of block with open popover/menu/drag | Popover/menu closes; drag cancels | E |
| EC-SYN-07 | Concurrent same-ID creation (paste of same doc in two clients) | Deterministic repair (`schema.md §10`) | P |
| EC-SYN-08 | Remote typing during local IME composition | Remote txs touching the composing block are deferred ≤ 1 s | E,M |
| EC-SYN-09 | Websocket flapping / sleep-wake / bfcache restore | Status debounced (no flicker); resync on `visibilitychange`/`pageshow` | E |
| EC-SYN-10 | 429/5xx from sync backend | Exponential backoff with jitter; `sync:status:error` after threshold; manual retry | U |
| EC-SYN-11 | Two `<Editor>`s with the same doc id in one tab | Share one adapter instance (ref-counted) or warn; no double-seeding | U |
| EC-SYN-12 | Large initial sync (50 MB state) | Progress UI; editor read-only until synced (option: edit-while-syncing for OT) | E |
| EC-SYN-13 | Clock skew / client time used anywhere | No logic depends on client clocks except display; timestamps from server where stored | U |
| EC-SYN-14 | Convex: `Unsynced steps could not be flushed after destroy` | Surfaced via `onSyncError`; unmount path awaits `flush()` when possible | U |
| EC-SYN-15 | Reload / offline start of a Yjs document with a store-backed persistence | Stored state (base + update log) restored in order; loaded updates never re-written; creator never seeds a second copy; store errors reported, never thrown | U |
| EC-CMT-01 | Two threads on identical/overlapping text | Both ids on the text (`excludes: ""`); `threadsAt` lists innermost first | U |
| EC-CMT-02 | Commented text deleted entirely | Thread becomes an orphan (`editor.comments.orphans()`), its `quote` is kept; nothing throws | U |
| EC-CMT-03 | Enter / merge inside commented text | The mark survives on both halves; merged ranges keep both ids | U |
| EC-CMT-04 | Copy → paste in the same document; cut → paste | Copy never duplicates a thread (marks shed); a cut that moves within the editor keeps the anchor | U |
| EC-CMT-05 | Paste HTML carrying `data-comment-thread` from elsewhere | Anchor stripped (a thread id from another document means nothing here) | U |
| EC-CMT-06 | `commentOnly` mode | Only `addMark`/`removeMark` of `comment` pass the guard; typing and other marks are refused | U |
| EC-CMT-07 | Export while threads exist | HTML/Markdown/text exports drop the anchors; canonical JSON and the Markdown sidecar keep them | U |
| EC-CMT-08 | Block-anchored thread whose block is removed | Reported as an orphan (index lookup, no scan) | U |
| EC-CMT-09 | Comment store rejects `create` | `Result` error (`E_STORE`), no mark applied, document untouched | U |
| EC-CMT-10 | Document edited while the store is creating the thread | The range is mapped through the edits; the mark lands on the same text | U |
| EC-CMT-11 | Undo after commenting | Anchors are history-free: undo never removes a mark whose thread still exists in the store | U |
| EC-CMT-12 | Hostile thread id (`"><script>`, 10 kB) in JSON or HTML | Sanitizer drops the mark; schema never sees it | U |
| EC-VER-01 | Diff two documents that share block ids | Blocks matched by id: edits are `changed` (attrs + word diff), never remove+add | U |
| EC-VER-02 | Diff documents whose blocks have no ids / ids regenerated | Exact content LCS, then same-type neighbors between matched anchors | U |
| EC-VER-03 | Blocks reordered | Only the blocks outside the longest in-order run are reported as `moved` | U |
| EC-VER-04 | Word diff of Arabic / CJK / emoji text | Unicode word boundaries (`Intl.Segmenter`); grapheme clusters are never split | U |
| EC-VER-05 | Huge text on both sides | Prefix/suffix trimmed; LCS skipped above the cell budget (one replace), never quadratic blow-up | U |
| EC-VER-06 | Restore a version | One content-replacing transaction, undo history kept, current content snapshotted first | U |
| EC-SAV-01 | Many pushes while a save is in flight | Latest wins, one request in flight, versions never reordered | U |
| EC-SAV-02 | Save throws / network down | Backoff with jitter up to `attempts`, then `error`; `flush()` or `retryNow()` retries | U |
| EC-SAV-03 | Version conflict from the store | `conflict` status + `onConflict(remote)`; nothing is overwritten until `resolveConflict()` | U |
| EC-SAV-04 | Offline then online | `offline` status, queue paused, resumes on `online` | U |
| EC-SAV-05 | Page hide with an unsaved value | `beacon` hand-off is tried; `flush()` otherwise | U |

## 16. Load, validate, migrate, normalize

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LOD-01 | Not-an-object / wrong root / `null` / empty string / empty doc `{type:"doc"}` | `Result.error E_INVALID_CONTENT` (never throw); empty doc → one empty paragraph | U |
| EC-LOD-02 | Unknown node/mark (newer schema or disabled feature) | Per `allowNewer`: readonly / preserve as `unknownBlock` / refuse; disabled feature → neutralized with issue | U |
| EC-LOD-03 | Missing/invalid attrs, wrong types (`width:"50%"`), out-of-range numbers | Clamped/defaulted with `E_INVALID_ATTR` issue; never silent | U,P |
| EC-LOD-04 | Duplicate/missing/malformed IDs | Repaired deterministically; issue emitted | U |
| EC-LOD-05 | Empty text nodes, text containing `\n`, `\u0000`, lone surrogates, BOM, bidi controls | Empty dropped; `\n` kept as text (lossless contract EC-LSS-09); NUL/lone surrogates removed with an issue; a leading BOM of a text input stripped; bidi/ZWJ/ZWNJ preserved | U |
| EC-LOD-06 | Extremely deep nesting (10k) / huge doc (50 MB JSON) | Iterative validation (no stack overflow); size limit → `E_SIZE_EXCEEDED` | U,B |
| EC-LOD-07 | `__proto__`/`constructor` keys, prototype pollution via attrs | Keys rejected; JSON parsed into null-prototype objects; test with hostile corpus | U |
| EC-LOD-08 | Other shapes (BlockNote-style JSON, HTML strings, Markdown) as `content` | `contentType` explicit; an optional importer maps BlockNote JSON; auto-detect disabled by default (no guessing) | U |
| EC-LOD-09 | Migration chain v0→v1→… with fixtures; migration throws | Failure isolated: original JSON preserved, editor opens read-only with error, nothing overwritten | U,P |
| EC-LOD-10 | `content` prop identity changes each render (inline object literal) | Ignored unless `documentKey` changes (documented; dev warning "content changed without documentKey") | U |
| EC-LOD-11 | Same JSON loaded twice → `canonicalize` equal; getJSON(setContent(x)) idempotent | Property test: `normalize(normalize(x)) = normalize(x)` | P |
| EC-LOD-12 | IDs after `ready` | Never null | U |

## 17. Modes & permissions

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-MOD-01 | Switch `edit → readOnly` with open slash/bubble/link popover/drag in progress | Overlays close, drag cancels, selection preserved, no remount | E |
| EC-MOD-02 | `checkOnly`: tasks toggle, nothing else editable | Checkbox transactions allowed through guard; typing/paste/drop blocked | E |
| EC-MOD-03 | `commentOnly`: add/remove `comment` marks only | Guard allows only comment mark steps; UI shows comment button only | U,E |
| EC-MOD-04 | Locked block (`lock`) edit attempt | Blocked; subtle shake + announcement; drag/delete disabled | E |
| EC-MOD-05 | Read-only: links, embeds, toggles, tabs in code, copy, find, text selection | Links open; toggles open/close (view state); copy/find work; selection allowed (no `user-select:none`) | E |
| EC-MOD-06 | Read-only styling vs disabled | No "disabled" graying for content; chrome hidden; caret hidden | V |
| EC-MOD-07 | Print/PDF | Chrome hidden; link URLs optional; page breaks; colors preserved (`print-color-adjust`) | V |

## 18. Overlays & layering

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-OVL-01 | Multiple overlays (slash + bubble + link + comment composer) | Overlay manager: exclusive groups, priority, stack; `Esc` closes top-most; no MutationObserver coupling | U,E |
| EC-OVL-02 | Host modal with transform/`overflow:hidden`/z-index wars | Portal root inside editor root + optional native top layer (`popover="manual"`), fallback to `position:fixed`; tested inside a transformed dialog | E |
| EC-OVL-03 | Shadow DOM / iframe hosts | Portal target resolves to the shadow root; Floating UI boundary correct | E |
| EC-OVL-04 | Scroll inside nested containers / window resize / zoom 200–400 % / pinch zoom | Popovers track anchor (`autoUpdate` while open); reflow without clipping | E |
| EC-OVL-05 | Focus return after closing popovers; focus trap in dialogs/sheets | Focus returns to the editor at the preserved selection; dialogs trap & restore | E |
| EC-OVL-06 | Host focus-trap libs (inert dialogs) around the editor | Editor inside dialog works; overlays portal inside the same trapped subtree | E |
| EC-OVL-07 | Outside click vs click on another editor/portal | Closes own overlays only; ignores clicks inside own portal root | E |
| EC-OVL-08 | Sticky host header obscuring anchored popover | `collisionPadding` config; default respects `scrollMargin` | E |
| EC-OVL-09 | Host with its own toasts (`notices={false}`) | The editor shows no notice toast; every notice still reaches `editor.on("notice")` in words a person reads (never an address or a developer message) | U |
| EC-OVL-10 | Menu opened from the grip or by keyboard | The focused list draws no ring of its own (no square ring inside the rounded menu); exactly one highlighted item shows the place | E |
| EC-OVL-11 | Shortcut hints in a right-to-left menu, slash menu, tooltip or shortcut list | Keys read left to right (`⌘D`, `1.`), never mirrored by the Arabic line (`D⌘`, `.1`). The find bar's option labels (`.*`, `ab`, `Aa`), command palette keys and inline menu hints are isolated (`<bdi dir="ltr">`, `dir`), never `*.`. | U |

## 19. Mobile & touch

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-MOB-01 | Keyboard show/hide; rotate; split-screen; hardware keyboard on iPad | MobileToolbar follows `visualViewport`; caret kept in view; no layout jump on hide | M,E |
| EC-MOB-02 | iOS Safari focus scroll quirks / Android `resize` modes | `scrollIntoView` with margins; `interactive-widget=resizes-content` guidance; tested in WebKit emulation | M |
| EC-MOB-03 | Long-press conflicts: drag vs selection vs context menu vs link preview | 250 ms long-press on handle only; content long-press = native selection; `-webkit-touch-callout` managed | M |
| EC-MOB-04 | Native selection handles vs our bubble toolbar | MobileToolbar in its "selection" context, and a selection bar under the selection, inside the window, clear of the system's handles; near the keyboard it goes over the selection. The focus stays in the text. | M |
| EC-MOB-05 | Double-tap zoom / pull-to-refresh / overscroll in webviews | `touch-action: manipulation`; `overscroll-behavior: contain` on the scroller | M |
| EC-MOB-06 | Dictation, autofill bars, Scribble (Apple Pencil) | Input events handled as composition/insert; no duplicate text | M |
| EC-MOB-07 | `inputmode`/`enterkeyhint`/`autocapitalize` per block/locale | Set on contenteditable root and updated per block type | E |
| EC-MOB-08 | Accessibility text scaling (Dynamic Type / Android font scale) | `-webkit-text-size-adjust`; layout reflows (no clipping) | M,V |
| EC-MOB-09 | Safe areas / PWA standalone / notch | `--muharrir-safe-*` from env or prop (Expo) | M |
| EC-MOB-10 | 44 px targets for handles, grips, chevrons, checkboxes | Hit-area expansion via pseudo-elements; automated size audit in e2e (`pointer:coarse` emulation) | E |
| EC-MOB-11 | Android Back / iOS swipe-back with sheets open | Host handles; library exposes `onRequestClose` & `useOverlayBackHandler` | M |

## 20. Accessibility

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-A11-01 | Screen reader (NVDA/JAWS/VoiceOver/TalkBack) in edit mode | Role/labels per `design-system.md §8`; structural announcements (heading level, list item n of m, table header) | M |
| EC-A11-02 | Live-region spam (typing, remote edits, progress) | Debounced, deduped, polite; milestones only for progress | U |
| EC-A11-03 | Drag-and-drop alternative | Keyboard move + menu + announcements | E |
| EC-A11-04 | Inputs inside atom NodeViews (caption, URL field, db cells) | `contenteditable=false` wrappers with real `input`s; focus/blur bridge; `Esc` returns to node selection | E |
| EC-A11-05 | Heading-level skip, missing alt, empty link text | Optional "accessibility checker" panel & status-bar hints (never blocks) | U |
| EC-A11-06 | Forced colors / high contrast / reduced motion / text spacing / 400 % zoom | Per `design-system.md §8`; axe + injected-stylesheet tests | E,V |
| EC-A11-07 | Task list semantics | Real checkbox semantics (`role=checkbox` + `aria-checked`) in edit & read-only | E |
| EC-A11-08 | Table semantics inside editor | Header cells `scope`; row/col counts exposed; keyboard navigation | E |
| EC-A11-09 | Skip links and landmarks | "Skip toolbar" link, toolbar landmark, content `main`-agnostic (host decides) | E |
| EC-A11-10 | Language changes announced | `lang` attrs on blocks/spans where set | U |
| EC-A11-11 | Safari leaves the focus on the page when a button is clicked | The clicked button has the focus, as in other browsers: `Esc` still closes the find bar after "Replace all" and a sheet returns the focus to its opener; buttons that keep the caret in the text are left alone |
| EC-OBS-01 | `editor.diagnostics.metrics()` | `readyMs`, `mountMs`, transaction/change/search counters, `lastTransactionMs`, `lastSearchMs`, upload lifecycle counts, `memoryEstimateBytes` that grows with the document | U |
| EC-OBS-02 | `performance.mark("muharrir:*")` timeline | `muharrir:ready`, `muharrir:change`, `muharrir:search`, `muharrir:mode`, `muharrir:destroy`, `muharrir:upload:*`, plus `performance.measure("muharrir:mount")`; absent `performance.mark` is fine | U |
| EC-OBS-03 | `onEvent` firehose for host APM | Every event with its typed payload, before the handlers; a throwing callback is logged and never breaks the editor | U |
| EC-I18N-11 | Pseudo-locale (`pseudoLocale(base)`, playground `en-XA`) | Every message is accented, ~35 % longer and wrapped in `⟦…⟧`; `{param}`s and plural/select syntax stay intact; the toolbar and page do not overflow and axe stays clean | U,E |
| EC-I18N-12 | Locale completeness check (`npm run i18n:check`, part of `lint:scripts`) | Every locale has the keys of `en` (parity), the same `{params}`, a plural `other` branch and balanced braces | U |

## 21. Security

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SEC-01 | Paste/import hostile HTML: `<img onerror>`, `<svg onload>`, `<math>`/mXSS, `<style>`, `<form>`, `<object>`, `<iframe srcdoc>` | Schema allow-list drops everything unknown; DOM-API rendering; corpus of 200 payloads (OWASP/PortSwigger lists) must yield inert docs | U |
| EC-SEC-02 | CSS injection via color/font/size attrs | Colors validated by strict grammar; fonts allow-listed; sizes numeric-bounded; no attr value reaches `style` unvalidated | U |
| EC-SEC-03 | `javascript:` etc. in link/media/embed/bookmark/mention `href` | EC-LNK-02 policy applied at all sinks, including `<Content>` SSR and exports | U |
| EC-SEC-04 | iframe embeds | Provider allow-list; `sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"` only for cross-origin providers; `referrerpolicy`; minimal `allow` | U |
| EC-SEC-05 | Prototype pollution / ReDoS / zip-bomb / JSON bomb | EC-LOD-06/07; input rules fuzzed with ReDoS corpus; import size limits | U,P |
| EC-SEC-06 | Markdown import with raw HTML | Parsed through the schema (DOMParser → PM), never inserted as HTML | U |
| EC-SEC-07 | Trusted Types / strict CSP hosts | No `innerHTML` with dynamic data in library code (lint); documented CSP requirements (`style-src-attr`) | U |
| EC-SEC-08 | AI: key exposure, prompt injection, URL injection, tool abuse | Proxy-only; delimiting; `urlPolicy` on outputs; confirm gates; call limits (`ai.md §A.5`) | U |
| EC-SEC-09 | Upload: MIME spoofing, polyglot files, SVG scripts, path traversal in names | Magic-byte sniffing; images via `<img>`; keys generated server-side; `nosniff` | U |
| EC-SEC-10 | Telemetry/PII | No content in events by default; opt-in `includeContent`; no network calls from the library except configured adapters | U |
| EC-SEC-11 | Supply chain | Lockfile, `npm audit signatures`, provenance, pinned Actions, dependency review, license gate (no GPL/AGPL/MPL runtime deps), secret scanning | CI |
| EC-SEC-12 | `window.open`/`rel` tab-nabbing; `target` injection | Only `_blank` allowed with `noopener noreferrer` | U |

## 22. Dates

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-DAT-01 | All-day vs datetime; DST transitions; time zone of viewer vs author | Date-only = calendar date (no TZ shift); datetime stored UTC ISO, shown in viewer zone | U |
| EC-DAT-02 | Hijri/Persian/Buddhist display calendars; Hijri variants differ by a day | Display via `Intl` calendar; documented variant (`islamic-umalqura` default for `ar-SA`, `islamic-civil` alt) | U |
| EC-DAT-03 | Natural-language parsing: ambiguous ("next Friday", "12/11"), localized month names | Locale-first parsing, preview chip before commit, never auto-guess without preview | U |
| EC-DAT-04 | Invalid/out-of-range dates, year < 1000 | Rejected in picker; loaded invalid → chip shows "Invalid date" + raw value preserved | U |
| EC-DAT-05 | Week start/weekend per locale; RTL calendar grid | `Intl.Locale#getWeekInfo`; grid mirrors (`calendar-locale.spec.ts`). Weekend days are not marked | V |

## 23. Limits & counts

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LIM-01 | Character limit with IME/emoji/ZWJ/paste truncation | Counts grapheme clusters (`Intl.Segmenter`); IME composition not counted until committed; paste truncated with message & undo | U,E |
| EC-LIM-02 | Word count for Arabic/CJK/Thai | Segmenter-based; matches reference corpus | U |
| EC-LIM-03 | Limits for blocks/depth/tables/columns/uploads | Enforced in commands, paste, import, agent ops; one consistent error code + message | U |
| EC-LIM-04 | Counts exclude/include nodes (code, math, mentions, captions) | Configurable `countOptions`; documented defaults | U |

## 24. Packaging & integration

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-PKG-01 | Duplicate React copies (hooks crash) / duplicate `@muharrir/core` / duplicate TipTap | Dev assertions with actionable messages (`MuharrirError hint`); `@muharrir/react` checks `core.VERSION` major.minor; peer pins | U |
| EC-PKG-02 | ESM/CJS, Jest consumers, Metro `exports`, Vite dedupe, Next `transpilePackages` | ESM-only, documented per tool; consumer test projects (Vite, Next, Expo-web, Jest) run in CI | CI |
| EC-PKG-03 | CSS import order & tree-shaking (`sideEffects`) | CSS files flagged as side effects; layers make order irrelevant | CI |
| EC-PKG-04 | Consumer TS strictness (`exactOptionalPropertyTypes`, `isolatedModules`, TS 5.0–7) | `publint`, `attw`, and a strict consumer project typecheck our `.d.mts` | CI |
| EC-PKG-05 | Tailwind v3/v4/preflight/hostile resets | Recipes tested via fixture hosts + screenshot | V |
| EC-PKG-06 | A profile editor ships features it never uses (comment = blocks size) | Catalogue injection: `@muharrir/core/lean | profiles`; unknown feature in a lean catalogue fails fast with a hint; same schema/data across profiles | U |
| EC-PKG-07 | React profile editors / lean `<Editor>` without a catalogue | `@muharrir/react/profiles` bind catalogues; lean `<Editor>` throws an actionable `MuharrirError`; context → prop precedence | U |
| EC-PKG-08 | Locales in lean vs full entries | The full entries resolve `locale: "ar"` by name; lean entries carry English only and take a definition (`LOCALES.ar`); an unknown id is English everywhere | U |
| EC-PKG-09 | Engine services per profile | `editor.uploads` / `embeds` / `comments` are built from the factory the enabled features provided; a profile without them gets inert services with the same shape and no implementation code; several media features build one upload plugin | U |
| EC-PKG-10 | Journal, agent, search and sorting in lean editors | The full entries install every service; a lean editor has inert ones (`search.available === false`, agent calls answer `E_UNSUPPORTED`, `blocks.sort` false) and each can be installed (`services`); a `journal` option without the journal service throws `E_FEATURE` with the fix | U |

## 25. React / Next lifecycle

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-RCT-01 | React StrictMode double mount / Fast Refresh / HMR | Create in effect with idempotent adapters; instance survives HMR keyed by `documentKey`; no duplicate listeners/uploads | E |
| EC-RCT-02 | SSR hydration mismatch (locale/date/random) | Deterministic render from props; no `Date.now()/Math.random()` in render; hydration test with `suppressHydrationWarning` forbidden | E |
| EC-RCT-03 | Concurrent rendering/transitions | `useSyncExternalStore` selectors (tear-free); no state in module scope | E |
| EC-RCT-04 | One failing NodeView/feature throws | Error boundary per NodeView: "This block failed to render" + raw JSON + copy; editor stays usable; `onError` | U,E |
| EC-RCT-05 | Async callbacks after destroy | Guarded by `isDestroyed`; no state updates after unmount | U |
| EC-RCT-06 | `prefers-color-scheme` / `prefers-reduced-motion` change at runtime | Live updates without remount | E |
| EC-RCT-07 | Two editors on one page (page + side-peek) | Independent stores/overlays/keymaps; focus scoped; test mounts 3 editors and interleaves typing | E |
| EC-RCT-08 | `documentKey` change mid-upload / mid-AI-stream / mid-sync | Uploads/AI aborted with events; sync flushed then swapped; no cross-document writes | E |
| EC-RCT-09 | Module-level mutable state anywhere | CI script `check-module-state` + two-editor test | CI |

## 26. Database (see `database.md` §7) and 27. AI (see `ai.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-DB-01 | Database deleted/forbidden; field type change; select option removed; formula cycles; concurrent cell edits; 5k-row paste | As specified in `database.md §7` | U,E |
| EC-DB-02 | Keys/pointer inside a database NodeView vs ProseMirror | `stopEvent`/`ignoreMutation` correct; no stolen keystrokes; `Esc`/arrow exits | E |
| EC-DBX-01 | filters per field type (text folding, numbers, select sets, checkbox, nested groups, removed fields) | As described | U |
| EC-DBX-02 | date filters: calendar days, relative `within` windows from an injected clock, range overlap | As described | U |
| EC-DBX-03 | sorting is stable with empties last; grouping lists every option, duplicates multi-select rows, pages with cursors | As described | U |
| EC-DBX-04 | aggregates ignore empties and never divide by zero; fractional order keys sit between neighbors | As described | U |
| EC-DBX-05 | starter templates only reference existing fields | As described | U |
| EC-DBX-06 | formula parser: precedence, associativity, positioned syntax errors, nesting/size limits | As described | U |
| EC-DBX-07 | formula evaluation: math, text (code points), lists, dates (month clamp), lazy logic, blank-cell semantics | As described | U |
| EC-DBX-08 | formula tooling: field refs, validation with positions, rename rewrite | As described | U |
| EC-DBX-09 | memory adapter: reactive stores, stable snapshots, positioned inserts, moves, formulas feed queries, views, duplicate | As described | U |
| EC-DBX-10 | database undo stack: update/create/delete/move, redo cleared by new edits, bounded to 50 | As described | U |
| EC-DBX-11 | CSV parse: RFC 4180 quotes/newlines/CRLF/BOM, delimiter detection, hostile input limits | As described | U |
| EC-DBX-12 | CSV export round-trips and neutralizes spreadsheet-formula injection | As described | U |
| EC-DBX-13 | CSV import infers field types and converts cells | As described | U |
| EC-DBX-14 | database block: opt-in feature, lossless reference round-trip, hostile ids sanitized, host registry per editor, view state not undoable, event isolation | As described | U |
| EC-DBX-15 | virtual window renders only visible rows + overscan for any scroll/size (property test) | As described | U |
| EC-DBX-16 | grid keyboard navigation follows reading direction, never wraps; tab wraps rows and releases at the ends | As described | U |
| EC-DBX-17 | board move planning: cross-column value rewrite, positions, multi-select swap, checkbox, no-op, keyboard alternatives | As described | U |
| EC-DBX-18 | view edits are pure: sort cycle, visible fields, widths, summaries, overlay filters, group flattening | As described | U |
| EC-DBX-19 | calendar math: month bounds/shift, grid weeks, Hijri months tile, week start | As described | U |
| EC-DBX-20 | calendar event layout: lanes never overlap, open ends, overflow per day | As described | U |
| EC-DBX-21 | rescheduling date cells: shift keeps time of day and duration, resize never inverts | As described | U |
| EC-DBX-22 | chart data: categories, aggregates, date buckets, series, scatter, config fallbacks, nice scales, paths | As described | U |
| EC-DBX-23 | timeline math: x↔day mapping, domain, ticks per zoom, RTL drag distance | As described | U |
| EC-DBX-24 | timeline bar edits: move/resize with separate or range fields never cross | As described | U |
| EC-DBX-25 | AI database source: allow-listed databases only, names/labels as vocabulary, fixable error messages | As described | U |
| EC-DBX-26 | static database HTML (SSR): all views, escaping, <Content databases> fill, row limit | As described | U |
| EC-DBX-27 | performance budgets: 100k-row query/search, 20k formula cells, O(1) windowing | As described | U |
| EC-DBX-28 | relation fields: links to rows of another database, titles, filters, sort/search by title, deleting a linked row, changing the target | Ids stored; titles shown; `hasAny/hasAll/hasNone`; dangling ids pruned on delete; target change clears links | U |
| EC-DBX-29 | rollup fields: aggregates of a related field, broken definitions, cycles between databases, formulas reading rollups | Recomputed when either database changes; `#REF` as a value; cycles terminate; filter/sort/aggregate like numbers/dates | U |
| EC-DBX-30 | relation/rollup in CSV and AI: export shows titles, import skips them, AI schema lists them | No exception, no data invented | U |
| EC-DBX-31 | Time grid math: zone → day/minute, wall time → instant (DST), timed vs all-day split, overlap packing, move/resize | Round-trips to the minute (DST gaps ±1 h), multi-day stays a bar, no overlap inside a column, resize never inverts | U,P |
| EC-DBX-32 | Table column headers drag to reorder the view's fields; a click still sorts; `Alt+Shift+←/→` and the column menu move a column; `Esc` cancels | One view edit (saved or draft per permission), announced; drop line mirrored in RTL; a drag never also leaves the block | E |
| EC-DBX-33 | The "+" bar under the rows: click adds one, drag down adds N (live ghost), drag back removes only EMPTY trailing rows | One history step per gesture (undo restores); `trimBlocked` when the last row has content; grouped views disable trimming | E |
| EC-DBX-34 | The "+" after the last column: click adds one text field, drag outward adds several in ONE schema update | Needs `editSchema`; never removes fields (destructive, stays a menu action) | E |
| EC-DBX-35 | `capabilities` option (`reorderRows/Fields/Columns`, `addRows/Fields/Columns`, `createRange`) on `<DatabaseBlocks>` / `<DatabaseView>` | Each switch is ANDed with `adapter.can()` and editability: it can only take an ability away; all off hides every handle | U/E |
| EC-DBX-36 | Axe clean with the new handles, light/dark × LTR/RTL | `role=row` children are cells only (the "+" is a `columnheader`) | E |
| EC-DBX-37 | Board columns reorder by their grip and `Alt+←/→`; `Esc` cancels | Stored as the view's group `order`; the "no value" column stays last | E |
| EC-DBX-38 | Board "Add column" (a select option) | `updateField` through the adapter; hidden without `editSchema` or with `addColumns:false` | E |
| EC-DBX-39 | List rows and gallery cards reorder by dragging (manual order only); the "+" bar adds rows | `planRowMove` neighbors, one undo step; a click still opens the row | U/E |
| EC-DBX-40 | Capabilities off: list rows stay put, no "+" bar | - | E |
| EC-DBX-41 | Calendar: drag across empty days creates an event spanning them (one day stays a plain date); pure builders `dayRangeCell` / `timeRangeCell` | Inclusive, either direction; the new event opens its popover; `Esc` cancels | U/E |
| EC-DBX-42 | Time grid: drag down an empty column creates a timed event for the covered 15-minute slots | Snapped, at least one slot, inside the day, DST-safe in the viewer's zone | U/E |
| EC-DBX-43 | Timeline: the "new item" lane creates an item across days (a click = one day) | Two-field and single-range-field timelines both supported | E |
| EC-DBX-44 | Two-way relations: `relation.reverse` pairs a field with its partner in the target database | Linking either side fills the other; unlinking, deleting rows and undoing a delete keep both in step; a single-link partner displaces the previous owner; backfill when a pairing is created on existing data; deleting a side keeps the partner as a one-way relation | U |
| EC-DBX-45 | Field editor: "Also show on the related database" (+ name) | The partner field appears on the related database, filled from existing links | E |
| EC-DBX-46 | Timeline hour zoom | Timed bars at 40 px/hour on the viewer's wall clock; drag and `Alt+←/→` snap to 15 minutes (one undo step each), edges resize, moves are DST-safe; all-day bars keep whole days | E |
| EC-DBX-47 | Time grid touch drag | A press-and-hold (350 ms) arms the drag and blocks scrolling; a quick swipe still scrolls; verified with synthetic touch events in Chromium only | E |
| EC-DBX-48 | Month calendar touch drag | A press-and-hold (350 ms) arms the drag and blocks scrolling/the long-press menu; a quick swipe still scrolls; `Esc` cancels; Chromium with synthetic touch only | E |
| EC-DBX-49 | Timeline pinch zoom | Two-finger spread/pinch (and Ctrl+wheel) change the zoom one level per gesture step, clamped at hour/year; `touch-action: pan-x pan-y` on the scroller | E |
| EC-DBX-50 | An event's own time zone | `zoneField` names a text field with each row's IANA zone; the grid stays in the view zone and the event shows its home time beside the grid time (DST-correct; nothing shown for invalid/equal zones or all-day dates) | E |
| EC-DBE-01 | table is an accessible grid: arrows, Enter edit/commit, database undo (not the page's) | As described | E |
| EC-DBE-02 | typing starts editing, Escape cancels, Delete clears, Space toggles checkbox | As described | E |
| EC-DBE-03 | header sort, filter popover and search narrow the rows; unsaved-view bar and reset | As described | E |
| EC-DBE-04 | select cells open a picker; options can be created on the fly | As described | E |
| EC-DBE-05 | add / duplicate / delete rows from the row menu; delete is undoable | As described | E |
| EC-DBE-06 | board moves cards by drag, Alt+Arrow keys and the Move to menu; one undo step per move | As described | E |
| EC-DBE-07 | Esc leaves the block (node selection), Enter enters it; page typing unaffected | As described | E |
| EC-DBE-08 | 100,000 rows: only visible rows in the DOM; last row reachable | As described | E |
| EC-DBE-09 | slash menu creates databases through the adapter | As described | E |
| EC-DBE-10 | axe-clean table and board, light/dark × LTR/RTL | As described | E |
| EC-DBE-11 | calendar: events on their days, month navigation, drag to reschedule, Alt+Arrow, add on a day, +N more | As described | E |
| EC-DBE-12 | calendar systems (Hijri grid), week start, week and day modes | As described | E |
| EC-DBE-13 | timeline: bars, zoom levels, drag move/resize, keyboard editing, today line | As described | E |
| EC-DBE-14 | chart: every kind renders SVG with titles; data table; field changes | As described | E |
| EC-DBE-15 | chart CSV export downloads | As described | E |
| EC-DBE-16 | a11y: calendar, timeline, chart axe-clean light/dark × LTR/RTL | As described | E |
| EC-DBE-17 | formula editor: validation, inserts, results in the table | As described | E |
| EC-DBE-18 | scrolling 100k rows stays within the frame budget | As described | E |
| EC-DBE-19 | pictures of every view | As described | E |
| EC-DBE-20 | relation / rollup: titles as chips, picker links a row, rollup follows, rollups read-only | No ids shown; rollup recomputed across databases; undo restores | E |
| EC-DBE-21 | relation / rollup in Arabic and in the dark theme | RTL layout, chips readable | V |
| EC-DBE-22 | time grid: timed events at their time, overlaps share the width, all-day events in the row above, "now" line | 48 px per hour, cluster columns, date-only stays a bar | E |
| EC-DBE-23 | time grid keyboard: `Alt+↑/↓` 15 min, `Alt+Shift+↑/↓` resize, `Alt+←/→` day, undo | Focus survives each update and each undo (the element is re-created) | E |
| EC-DBE-24 | time grid pointer: drag (snapped), across days, resize edge, `Esc` cancels, click opens | `Esc` cancels only the gesture (not the block); no accidental move on click | E |
| EC-DBE-25 | time grid: click an empty slot adds a row at that half hour | New row at that time, editor opens | E |
| EC-DBE-26 | time grid: axe clean, light/dark × en/ar | RTL mirrors gutter and columns | E,V |
| EC-DBE-27 | timed moves across a DST change keep the wall-clock time | `moveTimed(value, minutes, days, zone)`: 09:00 stays 09:00 (23 or 25 absolute hours later), minutes carry into the next day, no zone = absolute shift (headless) | U |
| EC-AI-01 | Ghost text: typing during request, IME, accept/dismiss races, RTL placement | Abort on any change; never while composing; ghost not in doc; logical end in RTL | E |
| EC-AI-02 | Streaming markdown with partial fences/tables/lists/emphasis & random chunking | Same final blocks regardless of chunking; preview never throws | P |
| EC-AI-03 | Agent edits while user types / target block deleted / stale hash | ID-based ops; typed errors back to the model; `baseHash` precondition | U,E |
| EC-AI-04 | OpenRouter framing: keep-alive comments, `[DONE]`, mid-stream error, split UTF-8, multi-tool deltas | Provider handles all (mock SSE tests) | U |
| EC-AI-05 | Rate limit/quota/abort/network drop | Typed error → localized UI; partial output preserved; retry with `retryAfter` | U |
| EC-AIX-01 | streams text deltas, usage and finish in the typed protocol | As described | U |
| EC-AIX-02 | multi-tool-call deltas are accumulated by index and emitted once, parsed | As described | U |
| EC-AIX-03 | a mid-stream error chunk ends the stream with a typed error (partial text kept) | As described | U |
| EC-AIX-04 | HTTP failures map to typed codes (retryAfterMs when given) | As described | U |
| EC-AIX-14 | query_database / describe_database: read-only, capped, redacted, errors as values | As described | U |
| EC-AIX-05 | aborting cancels the fetch and ends with finish:aborted (no error) | As described | U |
| EC-AIX-06 | the key can never be in the client: an endpoint at openrouter.ai is refused, auth is the user's token only | As described | U |
| EC-AIX-07 | injects the key server-side, strips client auth, forwards only whitelisted fields, streams SSE back | As described | U |
| EC-AIX-08 | refuses: unauthenticated 401, wrong method 405, model not allowed 403 (incl. fallbacks), bad body 400, too large 413 | As described | U |
| EC-AIX-09 | rate limit per user with Retry-After; the window slides | As described | U |
| EC-AIX-10 | several applyOperations calls with history:'join' undo as ONE step | As described | U |
| EC-AIX-11 | streaming markdown preview | As described | U |
| EC-AIX-12 | context builder | As described | U |
| EC-AIX-13 | review mode: edits are staged, the document is unchanged until accepted; accept-all is ONE undo step | As described | U |
| EC-AIX-14 | autoApply: edits apply immediately, attributed to the agent, one undo step for the whole run | As described | U |
| EC-AIX-15 | destructive tools need confirmation under autoApply (refused without it); in review mode they are just queued | As described | U |
| EC-AIX-16 | limits: maxToolCalls and maxEdits stop the run; maxTurns ends a looping model | As described | U |
| EC-AIX-17 | abort stops the run at once; edits already applied stay and undo as one step | As described | U |
| EC-AIX-18 | prompt injection: document text is framed as data, tool results are returned verbatim as data | As described | U |
| EC-AIX-19 | ghost text | As described | U |
| EC-AIX-20 | a single paragraph replaces text IN PLACE (block type and id stay); one undo step | As described | U |
| EC-AIX-21 | ghost controller | As described | U |
| EC-AIX-22 | cost control: min chars, per-minute cap, per-session cap, LRU cache for the same prefix | As described | U |
| EC-AIX-23 | privacy: the AI switch, the policy and beforeAI each stop the request | As described | U |
| EC-AIX-24 | agent compliance | As described | U |
| EC-AIX-25 | actions follow the selection: a caret offers page actions, a range offers text actions | As described | U |
| EC-AIX-26 | streams into the session, NEVER into the document; replace commits one undo step with a diff | As described | U |
| EC-AIX-27 | a conflicting edit under the selection refuses `replace` (E_CONFLICT) instead of overwriting | As described | U |

## 28. Search & replace (`search.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-FND-01 | Match spans bold/italic/link/comment mark boundaries | Single match; highlight continuous; replace keeps first character's marks | U,E |
| EC-FND-02 | Match across a hard break (`one<br>two`) | Literal `one two`/`one\ntwo` both match (`softBreakAsSpace`); regex `\n` matches | U |
| EC-FND-03 | Matches never cross block boundaries | Default: none; `multiBlock` regex mode reports matches but refuses structure-changing replace with a message | U |
| EC-FND-04 | Diacritics: `cafe` ⇄ `café` ⇄ `CAFÉ`; Hebrew niqqud | All match when `ignoreDiacritics` (default); exact mode distinguishes | U |
| EC-FND-05 | Arabic: tashkeel (`مُحَمَّد`), alef variants (`أ إ آ ا`), `ى/ي`, `ک/ك`, `ی/ي`, tatweel | Match under `arabicFolding` standard; `ة/ه` only under `loose`; replacement preserves the matched text's surrounding characters | U |
| EC-FND-06 | Whole word in Arabic, CJK, Thai, hyphenated words, apostrophes (`don't`), digits | Uses `Intl.Segmenter` words (not `\b`); `عالم` does **not** match inside `بالعالم`; CJK/Thai default to non-whole-word | U |
| EC-FND-07 | Grapheme clusters & emoji (ZWJ families, flags, skin tones, combining marks) | Matches never split a grapheme; searching a base letter doesn't match inside a combined cluster unless `ignoreDiacritics` | U |
| EC-FND-08 | Folding changes string length (ß→ss, ﬁ→fi, Arabic ligature forms) | Highlights/replacements map back through `normMap` to exact original ranges; no off-by-one on any index | U,P |
| EC-FND-09 | Regex: unsupported constructs (back-references, look-around) | `E_REGEX_UNSUPPORTED` with the construct named; no freeze; optional `unsafeNativeRegex` opt-in with time-slicing | U |
| EC-FND-10 | Catastrophic patterns (`(a+)+$`, `(.*)*x`) on long lines | Linear-time (RE2); completes within budget; UI stays responsive (ReDoS corpus) | P,B |
| EC-FND-11 | Empty-width/zero-length matches (`^`, `$`, `\b`, `a*`) | Ignored for highlight/replace-all (never infinite loops); counted as 0; message "pattern matches empty text" | U |
| EC-FND-12 | Replacement templates: `$1`, `$&`, `$<name>`, `$$`, `\n`, unknown group | Correct substitution; unknown group → error before applying anything | U |
| EC-FND-13 | Preserve case (UPPER / Capitalized / lower), mixed scripts, Turkish `İ/ı` | As specified; no-op for caseless scripts; locale-aware | U |
| EC-FND-14 | Doc changes between search and replace (typing, remote edit, AI) | Replace re-scans first; never edits a stale range; one-replace advances correctly | U,E |
| EC-FND-15 | Replace-all: 10k matches / 50k blocks | **One transaction, one undo step**, ≤ 400 ms; selection after last replacement; ids/schema valid | E,B |
| EC-FND-16 | Replace-all that would exceed `limits.characters` | Refuses as a whole, with a message | U |
| EC-FND-17 | Matches overlapping atoms (mention/emoji/math inline), locked blocks, read-only regions | Skipped and reported with reasons; others applied | U |
| EC-FND-18 | Matches inside closed toggles / collapsed sections / nested islands | Counted; navigating opens/mounts them; replace works (island via its own editor transaction, one undo step each, grouped in a replace-all report) | E |
| EC-FND-19 | Code blocks, captions, table cells, headings, list items | Included per scope options; replacement keeps structure; table-cell replace never changes spans | U,E |
| EC-FND-20 | Scope: selection, block, subtree; selection changes while the find bar is open | "In selection" captured at activation (stable range) and remapped; changing selection doesn't silently widen scope | E |
| EC-FND-21 | Navigation wrap-around, current index after edits, current match destroyed | Wraps with announcement; current moves to nearest surviving match; never points at a stale range | U,E |
| EC-FND-22 | Typing in the editor while a session is active | Incremental refresh of only changed textblocks; no full rescan per keystroke (budget ≤ 2 ms @50k blocks); highlights stay aligned | B |
| EC-FND-23 | 100k+ matches | `truncated` flag, "100,000+" count; highlights limited to viewport window; navigation still works via index | E,B |
| EC-FND-24 | Collab: remote edits during an active session; concurrent replace-all | Decorations mapped; counts update; replace-all atomic locally; convergence fuzz includes replace-all ops | P |
| EC-FND-25 | `readOnly`/`commentOnly`/`checkOnly` | Find works; replace UI disabled with explanation | E |
| EC-FND-26 | Find bar open/close focus & selection; `Esc` keeps current match selected | Focus returns to the editor with the match selected; closing clears decorations | E |
| EC-FND-27 | `Mod-f` with selection prefill (multi-line, very long, containing markup) | Prefills single-line, ≤ 200 chars; multi-line selection triggers "in selection" instead | E |
| EC-FND-28 | Shortcut policy `override/native/both`; native Ctrl+F in a contained large doc | Documented; native cannot see hidden/closed content → override recommended; tested that override doesn't break browser find outside the editor | E |
| EC-FND-29 | Mobile: sheet above keyboard, tiny viewport, RTL, IME input in the query field | Layout correct; composition doesn't trigger searches mid-composition; debounce respects `compositionend` | M,E |
| EC-FND-30 | Search history privacy / per-user namespace / `ephemeral` | Not persisted when `ephemeral`; namespaced by user | U |
| EC-FND-31 | `toSearchText` consistency with client folding | Server (Convex) and client agree on normalization (shared code + golden vectors) | U |
| EC-FND-32 | Deep link `#blockId?hl=term` | Scrolls, flashes, starts a read-only-safe find session; unknown block → message | E |
| EC-FND-33 | Search in documents with unknown/preserved blocks (`unknownBlock`) | Ignored for matches (raw JSON not searched); never altered by replace | U |
| EC-FND-34 | Index memory & lifetime | Built lazily; ≤ 1.25× text size; dropped after idle; no retention after `destroy` (leak test) | B |
| EC-FND-35 | Replace across marks where first char has `code`/`link`/`comment` marks | Marks inherited per policy (`first`); `comment` mark never duplicated onto the replacement unless the match fully covered it | U |

## 29. Behaviors: keys, pointer, touch, selection (`behaviors.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-BHV-01 | Key resolution order with overlay open + modal context (code) + global shortcut | Overlay wins; then modal; then global; `explainKey` reports the winning stage | U,E |
| EC-BHV-02 | `Esc` ladder: overlay → block select → parent → clear; during drag; during IME | Exactly per `behaviors.md §2.2`; never loses text; IME `Esc` cancels composition only | E |
| EC-BHV-03 | Staged `Mod-a` in paragraph / cell / code / list / callout / nested editor | text → container → document; in island selects child content first | E |
| EC-BHV-04 | Expand/contract selection (`Mod-Alt-Shift-←/→`) over Arabic/CJK/emoji text | grapheme → word → sentence → block via `Intl.Segmenter`; contract reverses exactly | U,E |
| EC-BHV-05 | Enter inheritance: dir/align/indent/line-height inherited; block colors not; marks carry except link/comment/code | As specified, including at heading end/middle/start | U |
| EC-BHV-06 | List `Enter` at end of item **with children** (`firstChild` vs `sibling`) | New first child by default; `sibling` option; no children lost; undo exact | U |
| EC-BHV-07 | Backspace "convert before merge" for heading/list/quote/callout/task | First press converts/lifts; second merges; atoms/isolating containers are selected first | U,E |
| EC-BHV-08 | Delete/Backspace on inline atoms (mention/emoji/date/math) and at link/code boundaries | Whole atom removed in one press; marks boundary behavior per table | U |
| EC-BHV-09 | Tab/Shift-Tab in list at depth limit, first item, table last cell, code selection, paragraph indent | No-op + announcement / add row / indent lines / indent attr, per context table | E |
| EC-BHV-10 | `Mod-Enter` per context (task toggle, toggle open, code exit, callout exit, paragraph new block, chat send) | As specified; in IME composition ignored | E |
| EC-BHV-11 | Click below last block / in margins / on gutter / between blocks / on atom frame | Caret/gap/NodeSelection per `hitTest` kinds; never lands inside hidden content | E |
| EC-BHV-12 | Double-click word selection in Arabic/Hebrew/Thai/CJK/mixed text and URLs | Matches `Intl.Segmenter` for the block `lang`; selects whole URL/email token | E |
| EC-BHV-13 | Triple-click in paragraph, list item, table cell, heading, caption | Selects the block's text only | E |
| EC-BHV-14 | Rubber-band block selection from the page margin (incl. RTL margin) with autoscroll | Selects intersecting blocks; Shift adds; `Esc` clears; no text selection artifacts | E |
| EC-BHV-15 | Right-click inside/outside selection; on link, image, misspelt word, table cell | Selection preserved when inside; caret placed otherwise; context menu/native menu as configured; never clears CellSelection | E |
| EC-BHV-16 | Hover handle hysteresis: fast diagonal moves, gutter corridor, nested blocks | Handle doesn't flicker or disappear while traveling to it; hides on typing/drag/composition | E |
| EC-BHV-17 | Mousedown on toolbar/menu must not blur the editor; inputs in popovers do | Selection preserved; `focusWithin` true; no blur-triggered saves | E |
| EC-BHV-18 | Outside click with portals/Shadow DOM/iframes/another editor | Uses `composedPath`; closes only own overlays | E |
| EC-BHV-19 | Touch long-press on handle vs scroll vs native selection; moving before 250 ms | Scroll wins when moved > 8 px early; drag only after hold; native selection untouched on content | M,E |
| EC-BHV-20 | Goal column across atoms/gaps/tables/empty blocks | Vertical navigation returns to the original x on the next text line | E |
| EC-BHV-21 | Caret scroll-into-view with sticky header, mobile toolbar, keyboard inset, nested scrollers | Minimal scroll; never hidden; no recentring jitter while typing | E |
| EC-BHV-22 | Scroll anchoring when content above grows (images, remote insert, AI) | Visible content doesn't jump (> 1 px): reserved sizes + compensation | E |
| EC-BHV-23 | Cut/copy with empty selection (`emptySelectionCopy`) | Default no-op; `"block"` copies current block; never copies/cuts nothing silently into clipboard | U |
| EC-BHV-24 | Key repeat (held Backspace/arrows/Enter) over 10k-block doc | No dropped keys; frame time within budget; undo grouping sane | B |
| EC-BHV-25 | Dead keys, AltGr combos, non-Latin layouts, numpad, Mac Option characters | Shortcuts don't swallow typed characters; AltGr (Ctrl+Alt) never triggers Ctrl+Alt shortcuts on Windows layouts | E |
| EC-BHV-26 | Spacebar/Enter on focused UI buttons vs editor typing | Activates the button, not the editor; focus ring visible | E |
| EC-BHV-27 | Selection invariants after every operation (fuzz) | Valid, visible, never inside closed/hidden content; text conservation oracle holds | P |
| EC-BHV-28 | Pointer type switching (mouse↔touch↔pen) mid-session on hybrid devices | Thresholds/affordances update per event `pointerType`; no stuck states | E,M |
| EC-BHV-29 | Browser/OS selection quirks: Safari triple-click extends into next block; Firefox ctrl-click on links; Chrome Android selection handles | Normalized or documented; per-browser tests (WebKit/Firefox/Chromium) | E |

## 30. Sorting & reordering (`behaviors.md §7`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SRT-01 | Sort list items with nested children | Siblings only; subtrees move with parents; stable; undo exact; selection restored by ids | U,E |
| EC-SRT-02 | Locale-aware collation (Arabic, German ä, Swedish å, numeric `item 2` < `item 10`) | `Intl.Collator(locale,{numeric:true})`; locale from block `lang`/editor locale; documented fallback | U |
| EC-SRT-03 | Sort table with merged cells / spanning header | Refused with clear message when spans cross sort region; otherwise OK; never corrupts spans | U,E |
| EC-SRT-04 | Table sort by number/currency/date/percent/mixed/blank columns, RTL numerals | Type detection per column with locale parsing; blanks last; mixed → text sort with notice; Arabic-Indic digits parsed | U |
| EC-SRT-05 | Header row/column present or absent; frozen/sticky header | Header excluded (auto-detected, overridable); row attrs/ids preserved | U |
| EC-SRT-06 | Sort tasks (completed to bottom) and checked state stability | Stable; checked preserved | U |
| EC-SRT-07 | Sort with selection spanning multiple lists/blocks of different types | Only comparable siblings sorted; others untouched; report | U |
| EC-SRT-08 | Reorder via drag when sort is "active" (sorted view in database) | In documents sorting is a one-time command (no persistent sorted state); databases keep view-level sort separately (`database.md`) | U |
| EC-SRT-09 | Sort in collab while others edit rows | One transaction; remote edits merge by row id/position mapping; convergence fuzz includes sort. `openOtSync` puts back by block id what a rebase would drop (`sync/keep-edits.ts`). | P |
| EC-SRT-10 | 5k-row table / 10k-item list sort | ≤ 200 ms; one undo step | B |
| EC-SRT-11 | Keyboard/AT sorting via menu/command palette; announcements | "Sorted 12 rows by Name (A–Z)" in live region | E |
| EC-SRT-12 | Reorder (drag/keyboard) of blocks inside nested islands & columns | Constrained to valid containers; island content moves as one unit | E |
| EC-SRT-13 | Multi-column table sort (`thenBy`) | The first column decides, later columns break its ties, each with its own direction and key type (auto per column); blanks last per group; stable; one undo step; a missing tie-break column is refused (`column-out-of-range`); works through `commands.sortTable`, `blocks.sortReport` and the agent op | U |

## 31. Nested editors (`nested-editors.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-NST-01 | Key/clipboard/composition events inside a child editor | Handled only by the child; parent never reacts (typing, paste, drop, IME) | E |
| EC-NST-02 | Click on island frame vs host | Frame → parent `NodeSelection`; host → focus child | E |
| EC-NST-03 | `↓`/`↑` at child boundaries | Synchronous handoff to neighboring parent block; first keystroke after handoff lands in the parent | E |
| EC-NST-04 | Parent arrows onto an adjacent island | Enter it (caret at start/end, goal-x kept); native skip-over prevented | E |
| EC-NST-05 | `Esc` inside child; then `Tab` | Selects island; Tab leaves editor (a11y) | E |
| EC-NST-06 | `⌫` at start of child / empty child | No leak; empty → select island first; second deletes | E |
| EC-NST-07 | Undo/redo while focus is in child vs parent | Isolated histories; `proxy` mode: parent undo restores previous child snapshot | E |
| EC-NST-08 | Rapid typing + parent autosave + attr write debounce | No lost characters; flush on blur/destroy/before save; ordering preserved | E,P |
| EC-NST-09 | Parent moves/deletes the island while child focused or flushing | Pending child write targets the right node (via `getPos` at write time) or is discarded safely; no exceptions | U,E |
| EC-NST-10 | Duplicate/copy-paste an island (attr and reference storage) | Attr: deep copy with new ids; Reference: same `docId` (linked) unless "Duplicate with content" creates a new doc | U |
| EC-NST-11 | Depth limit exceeded (2 default, 4 hard) | Insert refused with message; paste flattens deeper islands to static content + issue | U |
| EC-NST-12 | Reference cycles (A→B→A, self-reference) | Detected by `path/docId` chain; island shows "Circular reference" placeholder; no recursion | U |
| EC-NST-13 | Forbidden/missing/deleted referenced doc | `onMissing` placeholder with request-access hook; doc untouched | U,E |
| EC-NST-14 | Lazy mount: scroll into view, click, focus, search navigation, keyboard activation | Mounts synchronously on intent; first keystroke preserved; caret at click point | E |
| EC-NST-15 | `maxLive` eviction with unsaved edits in an evicted island | Eviction flushes first; never evicts a focused/dirty island | U |
| EC-NST-16 | 200 islands page load/scroll/memory | Lazy: ≤ 40 ms mount cost at load, ≤ 8 MB; eager mode documented slow | B |
| EC-NST-17 | Selection spanning into an island | Mapped to include the whole island; copy includes nested doc JSON; delete removes island | E |
| EC-NST-18 | Read-only/commentOnly/locked cascade; child more restrictive | Cascades; a child can't be less restrictive; mode switch updates islands without remount | E |
| EC-NST-19 | Different locale/dir/preset in island | Own `lang/dir`; UI mirrors per island focus; boundary keys mirror correctly | E,V |
| EC-NST-20 | Overlays from child (slash, bubble) and parent simultaneously | One overlay stack; exclusivity rules; `Esc` closes top-most; positions accurate (`geometry.md`) | E |
| EC-NST-21 | Comments/mentions/uploads inside islands | Anchors carry path; uploader inherited; placeholders tracked by manager across editors | E |
| EC-NST-22 | Find/replace across islands | Included; navigation mounts/focuses; replace-all groups per-editor transactions in one report | E |
| EC-NST-23 | Collab: concurrent edits to the same island attr (B) vs reference (C) | B: the last write wins; C: fine-grained via its own sync; fuzz covers both | P |
| EC-NST-24 | Export/import: expand vs reference; fidelity report | Round-trip exact for expand; reference mode lists references in report; package includes referenced docs on request | U |
| EC-NST-25 | SSR/hydration of islands | Static render → hydrate lazily; no mismatch | E |
| EC-NST-26 | Screen reader entry/exit announcements; focus order | "Editing embedded note, press Escape to return"; no trap | M,E |
| EC-NST-27 | Drag island by frame handle; drag text from child into parent (and reverse) | Frame drag moves island; text drags use paste pipeline into target schema with fidelity report | E |
| EC-NST-28 | Destroy parent while child has pending writes/uploads | Flush best-effort; uploads aborted/continued per policy; no orphan listeners | U |
| EC-NST-29 | Shadow DOM / iframe hosts | Island event isolation and portals work (composedPath/portal host) | E |
| EC-NST-30 | `history:"proxy"` memory/size with large child docs | Snapshots structurally shared where possible; capped depth; documented cost | B |
| EC-NST-31 | `defineNestedEditorBlock` (custom block, attr storage) | Valid id (`island` and malformed ids rejected); child document round-trips through JSON/HTML/lossless HTML; declared per editor (two editors never share blocks); coexists with the built-in `island` | U,E |
| EC-NST-32 | Reference storage format and sanitizing | Only `docId` (charset-checked, ≤128), cached `title` (≤200) and `preview` (≤500) are stored: never the document; hostile ids/titles/presets are cleaned; HTML/Markdown carry the title; fidelity notes list the dropped attrs | U |
| EC-NST-33 | Reference block loads from and writes to the store | `<Editor nestedStore>`; the child loads on mount (lazy modes `visible`/`focus`/`eager`), saves are debounced (300 ms) into one write, flushed on `Esc`, blur and unmount; the cached title follows the first line | U,E |
| EC-NST-34 | Missing document / no store | `onMissing: "placeholder"` (default) shows "not available" (`role=status`); `"empty"` opens an empty editor that creates the document on first edit | U,E |
| EC-NST-38 | Reference block without a document / "Change document" | With a store that can `list`, the block shows a search combobox (arrows, Enter, Esc cancels a change without leaving the block), lists documents, offers "Create “title”" only once the results for that title are in; chosen id + title are stored in the node | E |
| EC-NST-35 | Change from elsewhere | `store.subscribe` change → child reloads; the echo of our own save, or a change while unsaved text is queued, never reloads (no lost typing); deletion elsewhere → placeholder | U |
| EC-NST-36 | Save failure | `saveFailed` + announcement + `data-save-failed` outline; the text stays queued and the next change/flush retries; nothing thrown | U |
| EC-NST-37 | `NestedDocumentStore` contract (`nestedStoreContract` in `@muharrir/testing`) | Missing → `ok(null)`; save/load round-trip incl. Arabic; subscribe/unsubscribe | U |

## 32. Stores, journal & recovery (`stores.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-STO-01 | Crash/reload with unsaved edits | Journal offers Recover/Compare/Discard; remote never overwritten automatically | E |
| EC-STO-02 | Journal torn write / checksum failure / schema mismatch | Torn tail ignored; corrupt record skipped with report; newer schema → recover as read-only JSON export | U,P |
| EC-STO-03 | CAS save conflict (two tabs/devices) | `{conflict: remote}`; UI: keep mine / take theirs / merge (block reconcile); nothing lost | U,E |
| EC-STO-04 | Duplicate/retried save (network flap) with idempotency key | Applied exactly once; same result returned | U,P |
| EC-STO-05 | Store returns a different `docHash` than sent | `E_SAVE_MISMATCH`; retry; alert; paranoid mode re-load compare | U |
| EC-STO-06 | Quota exceeded / IndexedDB unavailable / private mode / Expo restrictions | Fallback to memory with visible "unsafe: changes only in this tab" notice; remote sync continues | U,E |
| EC-STO-07 | Safari 7-day eviction / OS storage purge | Treated as non-durable; journal never the only copy once the remote is reachable; documented | M |
| EC-STO-08 | Multi-tab same doc: writer election, follower behavior, leader tab closes | New leader elected within 2 s; no duplicate saves; follower live-updates | E |
| EC-STO-09 | Logout/user switch on shared device | `stores.clear({userId})`; namespaced keys prevent cross-user bleed; test with two users sequentially | E |
| EC-STO-10 | `ephemeral` editors | No writes to any persistent store (spy on IndexedDB/localStorage/network) | E |
| EC-STO-11 | Draft restore for chat/comment composers across reload, edit, send failure | Restored exactly; cleared only after successful send; failure keeps draft | E |
| EC-STO-12 | Outbox: uploads/blobs persisted across reload; large blobs | Resume after reload; blob size cap; missing blob → Retry-with-file prompt | E |
| EC-STO-13 | Storage latency spikes (slow IDB) | Never blocks typing; journal skips/coalesces; backpressure metrics | B |
| EC-STO-14 | Slice persistence migrations (`version` bump) | Old persisted slice migrates or resets with default; never throws | U |
| EC-STO-15 | Composed stores read-through/write-behind: ordering, failure of write target | Cache never ahead of durable store without outbox entry; failures surface; hash-compare in `mirrorStores` | U,P |
| EC-STO-16 | Delta journal compaction / replay determinism | Replay yields identical canonical JSON as live state (property test) | P |
| EC-STO-17 | Journal while collab is active | No double-journaling; recovery uses adapter state; status exposed | U |
| EC-STO-18 | Encrypted store: key unavailable/rotated | Graceful "locked" state; no plaintext fallback written | U |
| EC-STO-19 | Large documents (50k blocks) journal/save | Delta journal; chunked remote save; budgets honored | B |
| EC-STO-20 | `documentKey` change mid-save/mid-journal | Old doc flushed to its own keys; no cross-document writes | E |
| EC-STO-21 | Time/clock skew affecting TTL/expiry | TTLs use monotonic/server-agnostic logic; skew can only shorten retention, never corrupt | U |
| EC-STO-22 | Concurrent `KeyValueStore` writers (multi-tab) to the same key | Last-writer-wins with `subscribe` notifications; documented; contract suite covers | U |
| EC-STO-23 | `DocumentStore.subscribe` remote update while local edits pending | Block-level reconcile (not overwrite); conflict surfaced; local edits preserved | E |
| EC-STO-24 | Convex document size limit / chunking | Chunked or externalized storage with pointer; load reassembles; integrity hash across chunks | U |
| EC-STO-25 | Scratch stores disposal (unmount, TTL, key change) | Listeners/timers/uploads released; leak test | U,B |

## 33. Lossless data & fidelity (`fidelity.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-LSS-01 | JSON/HTML-lossless/Markdown-extended/`.muharrir` round-trip over random docs (all features, RTL, ZWJ, empty blocks) | `canonical(from(to(d))) = canonical(d)` exactly | P |
| EC-LSS-02 | L2 exports (portable MD, text, DOCX, CSV) | Fidelity report lists exactly the losses (oracle: diff == report); `strict` throws | P,U |
| EC-LSS-03 | Markdown sidecar: body unchanged | Exact restore of full doc (ids, attrs, marks) | U |
| EC-LSS-04 | Sidecar after external edits: text edit, delete, insert, reorder, type change | Unchanged restored 100 %; edited re-attached ≥ 98 %; new never falsely merged; ambiguous reported | P |
| EC-LSS-05 | Sidecar tampered/corrupt/truncated/hash mismatch/oversized | Falls back to portable import + report; never throws; never trusts sidecar HTML/URLs (re-validated through schema/url-policy) | U |
| EC-LSS-06 | Sidecar security: hostile JSON (prototype keys, deep nesting, giant arrays) | Same hostile-corpus protections as normal load | U |
| EC-LSS-07 | Duplicate IDs after external copy/paste of Markdown blocks | Deterministic repair; report lists duplicates | U |
| EC-LSS-08 | Comments on deleted/edited blocks after external edit | Threads orphaned/re-anchored with reasons; none silently dropped | U |
| EC-LSS-09 | Unicode fidelity: bidi controls (LRM/RLM/FSI…), ZWJ/ZWNJ, variation selectors, non-BMP, combining marks, NBSP, tabs, `\r\n`, BOM | Preserved exactly in lossless formats; normalization (`\r\n`→`\n`) reported where it happens (portable MD); never silent NFC/NFKC on content | U,P |
| EC-LSS-10 | Lone surrogates / NUL / control characters in input | Rejected at load with issue (cannot be represented in JSON/HTML safely); exports never produce them | U |
| EC-LSS-11 | Attr numeric precision & ranges (`width` 33.333, `aspectRatio`, colwidth arrays) | Exact round-trip (no float drift: serialized with shortest round-trip repr) | P |
| EC-LSS-12 | Date/time fidelity (date-only vs datetime, zones, calendars) | Stored value round-trips; display calendar not stored; no TZ shifts in date-only | U |
| EC-LSS-13 | Asset handling in `.muharrir`/HTML/MD: embed/reference/rehost; missing assets; huge assets | Policy honored; checksum per asset; missing assets reported; size caps; streaming zip (bounded memory) | U,B |
| EC-LSS-14 | Upload placeholders in exports | Policy: omit with report / export as interrupted; never a `blob:` address; both reports count the file | U |
| EC-LSS-15 | Nested editors (B/C), databases, mentions, comments in exports | Expand/reference per option; database snapshot export; mentions lossless via directives; comments only in package/`includeComments` | U |
| EC-LSS-16 | DOCX round-trip within profile; RTL paragraphs, fonts, tables with spans, images, lists | L2 within profile; report for the rest; Word/Docs opening checks in golden corpus | U |
| EC-LSS-17 | Google Docs/Word/Notion/Obsidian import golden corpus | Expected JSON + report committed; any change reviewed | U |
| EC-LSS-18 | Idempotence: `export(import(export(d)))` stable bytes | Byte-identical for lossless formats | P |
| EC-LSS-19 | Cross-version: v1 fixtures loaded by vN (migrations), exported, re-imported | Same canonical JSON after migration; never loses unknown attrs (preserved or reported) | U |
| EC-LSS-20 | Import limits (size/depth/cells) and partial failures | Fail closed with report or truncate **only with explicit report**; never partial silent import | U |
| EC-LSS-21 | Concurrent attr edits (same key / different keys) under sync | Different keys merge; the last write to the same key wins; fuzz verifies (`packages/core/tests/sync-attrs.test.ts`). There is no `sync:conflict` event | P |
| EC-LSS-22 | Offline edits rejected by server (permission/schema) | Preserved locally; offered as `.muharrir`/JSON download; no loss | E |
| EC-LSS-23 | Fault-injection stores (truncate/duplicate/reorder/corrupt) | Detected (hash/CAS/length framing) or healed; never accepted silently | P |
| EC-LSS-24 | Fidelity report schema evolution | Versioned; old consumers ignore unknown fields | U |
| EC-LSS-25 | Streaming/partial exports of huge docs | Chunked serialization with bounded memory; progress/abort; deterministic output | B |
| EC-LSS-26 | Policy `redact` applied on export/copy/AI | Redaction reported in fidelity (as intentional loss) and recorded for exports (`policy/exports.ts`). Copying does not redact, because a cut and paste must not lose text | U |
| EC-LSS-27 | Pasted internal JSON from another Muharrir version/preset/disabled features | Neutralized per receiving schema with report (no hidden drops) | U |
| EC-LSS-28 | Markdown extended syntax inside code fences / quoting / HTML blocks | Directives never parsed inside code; escaping rules round-trip | P |
| EC-LSS-29 | Line endings/encodings in files (UTF-8 BOM, UTF-16) | Decoded correctly; reported if transcoded | U |
| EC-LSS-30 | Round-trip through external tools (git diff/merge on `.md` with sidecar) | Merge conflicts in sidecar region handled: sidecar ignored with report when hash invalid; body wins. Text after the sidecar and both sides of a git conflict are kept. | U |

## 34. Geometry & positions (`geometry.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-POS-01 | Popover/bubble anchored under scale/zoom/nested scroll/Shadow DOM/iframe | ≤ 1 px (0 at top-level host) | E |
| EC-POS-02 | Editor inside a CSS-`zoom` or transformed host dialog | Portal host resolved outside offending ancestors/top layer; dev warning; positions exact | E |
| EC-POS-03 | Caret rect for empty blocks, atoms, gap cursor, end of wrapped line, bidi boundary | Usable rect (never zero-size/NaN); both carets exposed at bidi boundaries | E |
| EC-POS-04 | Selection spanning lines/blocks: bubble anchors to first line inline-start | Not the center of the bounding box; flips below when clipped | E |
| EC-POS-05 | RTL scroll containers (`scrollLeft` ≤ 0), horizontal table scroll, sticky columns | Helpers normalize; handles/guides align | E |
| EC-POS-06 | Sticky/fixed host header overlapping the top | Auto-detected `collisionPadding`/`scrollMargin`; caret and popovers never hidden | E |
| EC-POS-07 | Mobile keyboard show/hide, `visualViewport` resize/scroll, pinch zoom | Docked UI follows; overlay positions use visual viewport offsets; hover UI disabled when pinch-zoomed | M,E |
| EC-POS-08 | Fractional DPR (1.25/1.5) lines and borders | `snap()` yields crisp 1-px lines; no 0.5 px shimmer | V |
| EC-POS-09 | Fonts/images loading shift layout while overlay open | Overlay re-anchors before next paint; no stale position frame | E |
| EC-POS-10 | Container resize (sidebar toggle, split pane) while handle/menu open | Re-measure on `ResizeObserver`; positions correct within 1 frame | E |
| EC-POS-11 | Drop indicator in nested lists/columns/toggles/cells at any scroll offset (RTL too) | Within ±1 px of computed gap; depth by pointer x; mirrored in RTL | E |
| EC-POS-12 | `posAtCoords` blind spots (margins, between blocks, inside atoms, nested islands) | `hitTest` returns the right kind/pos; corpus of 60 points | E |
| EC-POS-13 | Scroll containers: window, nested overflow, `overflow: clip`, scroll-snap, `scroll-padding` | `scrollIntoView` scrolls the right ancestor minimally; honors padding/snap | E |
| EC-POS-14 | Large documents: block index build/lookup cost; virtualized/contained blocks | O(log n) lookup; build ≤ 20 ms @50k; invalidation incremental | B |
| EC-POS-15 | Presence carets/labels near edges, in tables, wrapped lines, RTL | Within 1 px of `coordsAtPos`; labels flip/clip-avoid | E |
| EC-POS-16 | Find highlights & current-match outline positions in scroll/zoom/RTL | ≤ 0.5 px vs match range rects | E |
| EC-POS-17 | Tooltips on handles/buttons near viewport edges, in portals, RTL | Flip/shift; never clipped; delay rules | E |
| EC-POS-18 | Top layer (popover API) availability/fallbacks across browsers | Falls back to body host; z-order tokens; tests per browser | E |
| EC-POS-19 | Media resize math under scale/zoom/DPR; handles at corners in RTL | Pointer delta divided by effective scale; edges follow logical side | E |
| EC-POS-20 | Multiple editors/overlays stacking contexts (modal over editor over page) | Single overlay manager; z-order via tokens/top layer; no cross-editor interference | E |
| EC-POS-21 | Forced layout audit during typing/drag/scroll | Zero forced reflows in handlers (trace assertion) | B |
| EC-POS-22 | Print/PDF layout positions (page breaks, columns, tables) | No overlays; geometry-independent | V |
| EC-POS-23 | Browser zoom 25 %–500 % | Layout reflows; overlay positions exact at all levels | E |
| EC-POS-24 | Wrapped long words/URLs and `overflow-wrap:anywhere` | Caret/rects correct per fragment | E |
| EC-POS-25 | CSS `writing-mode` vertical text (documented unsupported) | Clear unsupported notice; no crashes | U |

## 35. Chat composer & profiles (`profiles.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-CHT-01 | `Enter` sends, `Shift+Enter` newline; touch devices default to newline + send button | Per `submitOn`; `enterkeyhint="send"` on mobile | E |
| EC-CHT-02 | Enter during IME composition (CJK/Arabic keyboards, predictive text) | Never sends; confirms composition only | E,M |
| EC-CHT-03 | Send failure (network/validation) | Content, attachments and caret preserved; error shown; retry works; no duplicate send (idempotency key) | E |
| EC-CHT-04 | Double-send (rapid Enter, button double-click) | One message; composer locked while pending | E |
| EC-CHT-05 | Draft persistence across reload/navigation/conversation switch | Keyed per conversation; restored; cleared on send; `ephemeral` off | E |
| EC-CHT-06 | Auto-grow min/max rows; paste large text; RTL; resize on font load | Smooth growth, scroll inside at max, no layout jump, caret visible | E,V |
| EC-CHT-07 | Attachments tray: paste image/files, drag-drop, cancel/retry, limits, order | Tray items track uploads; `onSubmit` waits or blocks per `awaitUploads`; limits enforced | E |
| EC-CHT-08 | Mentions/emoji/slash commands inside chat; mention list in RTL; mobile | Same grammar as full editor; sheet on mobile; structured refs in output | E |
| EC-CHT-09 | Markdown shortcuts and typography in chat (code, quotes, lists); `chat.markdownShortcuts` off | Honor toggles; no rule firing inside code | U,E |
| EC-CHT-10 | Edit-in-place of a sent message (lazy editor swap), `Esc` cancels, Enter saves | Static message ↔ editor swap with identical layout; caret at click point; unsaved changes warning on navigation | E |
| EC-CHT-11 | Quote/reply insertion and removal | Quoted block with attribution; backspace removes quote cleanly | E |
| EC-CHT-12 | Message list of 5,000 messages (static `<Content>`) + one composer | Scroll 60 fps; memory ≈ 5k × 0.8 KB; no editor instances in the list | B |
| EC-CHT-13 | Typing indicator events throttling/privacy | ≤ 1 event / 3 s; no content; stops on blur/send | U |
| EC-CHT-14 | Output formats consistency (`json`, portable `markdown`, `text`) | All derived from one snapshot; mentions structured; round-trip lossless for JSON | U,P |
| EC-CHT-15 | Character/word/mention/attachment limits and paste truncation | Counter, warnings, message; server limits are host's | U,E |
| EC-CHT-16 | Accessibility: composer label/role, send/disabled states, announcements, 44 px targets | axe clean; announcements for send/failure | E |
| EC-CHT-17 | `inline` profile: Enter disabled, paste flattening, newline stripping, placeholder, max length | Single-line semantics; `submitOn`; no blocks created | U,E |
| EC-CHT-18 | Profile switching (chat → blocks) on stored content | Content unchanged; features simply enable; no migration | U |
| EC-CHT-19 | Many composers on one page (inline reply boxes in a thread list) | Lazy mount on focus; ≤ `maxLiveEditors`; memory budget holds | B |
| EC-CHT-20 | Offline send: queue in outbox, optimistic message, retry order, failure state | Messages queued durably; order preserved; duplicates impossible (one queue entry per idempotency key; the host de-duplicates redeliveries) | U,P |
| EC-CHT-21 | Outbox in several tabs of the same conversation | One leader (Web Lock) persists and delivers; followers mirror its items and forward enqueue / retry / discard (acknowledged, re-sent); the next tab takes over when the leader's tab closes and delivers the persisted queue; no duplicates | U/E |

## 36. Reliability & diagnostics (`reliability.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-REL-01 | Feature plugin throws inside a transaction/handler | Caught at the boundary; document intact; feature disabled for session after N failures with notice; `error` event | U,E |
| EC-REL-02 | NodeView render throws / hangs | Per-node error boundary placeholder with raw JSON + copy; editor usable | E |
| EC-REL-03 | Adapter failure (uploader/sync/AI/store) | Degrades per ladder; local-only mode banner; journal on; no crash | E |
| EC-REL-04 | Load throws (migration/validation/feature) | **Safe mode**: read-only + raw viewer + export; original JSON untouched | U,E |
| EC-REL-05 | `diagnose()` detects: duplicate/missing ids, schema invalidity, orphan uploads/threads, history/collab conflict, decoration desync | Typed report; zero issues after every fuzz op | P |
| EC-REL-06 | Flight recorder & `replay(log)` | Replay reproduces a recorded bug deterministically; no content captured by default | U |
| EC-REL-07 | Crash-during-save/upload/replace-all (fault injection at every step) | Recoverable state; no partial application (atomic transactions) | P |
| EC-REL-08 | Unhandled promise rejection / error in event handlers of host callbacks | Isolated; reported via `onError`; editor continues | U |
| EC-REL-09 | Long tasks (> 50 ms) during interaction | Measured via PerformanceObserver in CI; budgets; offenders listed in report | B |
| EC-REL-10 | Memory pressure / `deviceMemory` low → lite mode | Auto-enabled caps; functionality intact | E |
| EC-REL-11 | Browser extension/spellcheck/Grammarly DOM mutations inside the editor | `ignoreMutation` policies; no document corruption; documented attributes to opt out (`data-gramm="false"`) | E |
| EC-REL-12 | Translation tools (Google Translate/Chrome translate) mutate DOM | `translate="no"` on UI chrome; the content follows the page; no crashes | E |
| EC-REL-13 | Page lifecycle: bfcache restore, tab discard, `freeze/resume` | State re-validated on `pageshow`/`resume`; adapters reconnect; no stale editor | E |
| EC-REL-14 | Chaos suite (network flap + storage failure + tab close mid-operation) | The invariants in `reliability.md §1` hold | P |
| EC-REL-15 | Self-test mode in production builds (sampled `diagnose()`) | Overhead ≤ 1 % CPU; results to `onEvent` | B |

## 37. Memory & footprint (`profiles.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-MEM-01 | Create/destroy 100 editors per profile | Heap Δ < 2 MB; no detached DOM; listeners = baseline | B |
| EC-MEM-02 | Mount/unmount 1,000 NodeViews of each heavy type (image, table, code, embed, math) | No growth; observers disconnected | B |
| EC-MEM-03 | Long session: 1 h scripted typing/formatting/undo at 10k blocks | Heap growth < 10 %; undo capped; decorations stable | B |
| EC-MEM-04 | Image-heavy doc (1k images): decode/blob lifecycle | `blob:` revoked; `ImageBitmap.close()`; lazy decode; heap bounded | B |
| EC-MEM-05 | Large paste/import (50 MB) peak memory | ≤ 3× input; abortable; UI responsive | B |
| EC-MEM-06 | Search index retention and release | Dropped after idle; none after destroy | B |
| EC-MEM-07 | Yjs doc growth with heavy editing (tombstones) and GC | GC on; compaction cadence keeps size bounded; documented | B |
| EC-MEM-08 | Lite mode on low-memory devices | Caps applied; budgets met | B |
| EC-MEM-09 | Bundle budgets per profile (`size-limit`) | Fail CI on regression; per-feature import tree-shaking test | CI |
| EC-MEM-10 | Dependency budget (unique runtime packages, licenses) | `check-deps-budget`, `check-licenses` green | CI |
| EC-MEM-11 | Instance cost regression (create ms / KB per profile) | Benchmarks vs baseline with tolerance | B |
| EC-MEM-12 | 5k-message chat list + composer | ≈ 4 MB total for messages; composer cost per profile budget | B |

## 38. Expo DOM bridge (`platforms.md`, `api.md §8`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-EXP-01 | Props that cannot cross the bridge (functions outside native actions, `Date`, `File`, components, cycles, `NaN`) | `checkDomProps` names every offending path and kind; native actions and plain JSON pass | U |
| EC-EXP-02 | Reads are request/response: the handle returns `void` | `createSnapshotClient` resolves per request id, times out (`E_IO`), rejects on dispose, ignores foreign events | U |
| EC-EXP-03 | Native handle misuse (unknown command, editor not ready, rejected content) | Never throws inside the webview: an `error` event with a code; only allow-listed commands run | U |
| EC-EXP-04 | Upload: native `signUpload`, PUT in the webview | The uploader signs through the action; mention search drops stale answers; a rejected `onChange` becomes an `error` event, not an unhandled rejection | U |
| EC-EXP-05 | Native key-value actions as a `KeyValueStore` | TTL enforced on read; JSON round trip; `delete`/`list` forwarded | U |
| EC-EXP-06 | `DomEditor` boots from JSON props, reports changes through the action, swaps documents by `documentKey`, honors `readOnly` mode | Debounced `onChange(json, meta)`; no remount for new action identities; mobile toolbar on by default | U |
| EC-EXP-07 | Safe area and reduced motion from native props | `--muharrir-safe-*` on the root **and** the portal host; `data-muharrir-motion="reduce"` zeroes motion tokens; rotation updates both | U,E |
| EC-EXP-08 | Real devices: keyboard, Arabic IME, dictation, share sheet, haptics | Checked by hand. Not verified in this repository | M |
| EC-EXP-10 | The Expo DOM example (`apps/examples/expo-dom`) | Compiles against the current `@muharrir/*` types (stand-ins for Expo / RN APIs); no `package.json` in the folder (workspaces must not install Expo); NOT run on a device | U |

## 39. Shadow DOM and host CSS (`platforms.md §7–8`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SHD-01 | `<Editor shadow={{ styles }}>` on a page with a hostile global stylesheet | Editor renders inside an open shadow root with adopted styles (`<style>` fallback); page CSS (`!important`, universal selectors) does not reach it and Muharrir's CSS does not leak out | U,E |
| EC-SHD-02 | Typing, shortcuts, toolbar clicks and toolbar roving focus inside the shadow tree | Work as outside (focus and `activeElement` are read from the editor's own tree, not the document) | E |
| EC-SHD-03 | Overlays (bubble, slash, link popover, mobile toolbar) with the editor in a shadow root | Mounted inside the same shadow tree (top layer works); the bubble sits on the selection's first line within 24 px | U,E |
| EC-SHD-04 | Click inside a popover whose page listens on `document` | Not treated as an outside click (`composedPath`, not the retargeted `event.target`); Esc closes | E |
| EC-SHD-05 | axe across the shadow boundary | No violations | E |
| EC-CSS-01 | Fixture page renders every block type for host-CSS probes | All 20+ probed elements exist | E |
| EC-CSS-02 | Host preflight inside `@layer base` (Tailwind v4 style) | Computed styles of the editor identical to a clean page | E |
| EC-CSS-03 | Host preflight UNLAYERED (Tailwind v3, normalize.css) with the layered build | Known break (unlayered rules beat every layer): the test asserts the difference so the documentation stays honest | E |
| EC-CSS-04 | Same host with the flat build (`muharrir.flat.css`) imported after the reset | Identical to a clean page (lists, marks, buttons, tables, code, links, headings) | E |
| EC-CSS-05 | Reset-everything stylesheet (Meyer style, unlayered) with the flat build | Identical to a clean page | E |

## 40. Next.js consumer fixtures (`platforms.md §3`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-SSR-01 | `<Editor>` rendered on the server (`renderToString`) | The document is in the HTML as static `muharrir-prose` (same classes as the live editor), no `contenteditable`; `ssr="none"` renders an empty surface; `@muharrir/react/ssr` exports the same `Content` | U |
| EC-SSR-02 | Hydrating that markup | No hydration/recoverable error; static prose replaced by the live editor right after | U |
| EC-NXT-01 | Next.js example, raw HTTP response | Editor content is in the HTML before any JavaScript | E |
| EC-NXT-02 | Browser load with console capture | No hydration mismatch warning; live editor present; typing works and updates the Markdown view | E |
| EC-NXT-03 | Layout shift while swapping static prose for the live editor | Cumulative layout shift < 0.05 | E |
| EC-NXT-04 | React Server Component page with `@muharrir/react/ssr` `Content` | Document (incl. Arabic) is in the HTML; no `contenteditable`; no editor engine script loaded; axe clean | E |
| EC-NXT-05 | Control: the editor page does load the engine | The negative check in EC-NXT-04 can fail | E |

## 41. Export: DOCX, CSV, XLSX (`fidelity.md`, `@muharrir/export`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-DCX-01 | Export a document with headings, marks, links, nested/ordered/task lists, quote, code, divider, page break, RTL paragraph, table with spans, image | Well-formed OOXML with every required part; structure mapped (styles, numbering instances, `gridSpan`/`vMerge`, `w:bidi` + `w:rtl`); pure (same bytes) | U |
| EC-DCX-02 | Hostile content on export: `javascript:` links, control characters, remote images | No unsafe relationship, XML stays well formed, image becomes a placeholder; every case is in the report | U |
| EC-LSS-16 | DOCX round trip within the profile | Export → import reproduces headings, marks, links, lists (nested/ordered/task), quote, code, tables with spans, alignment, direction; imported JSON loads into the editor; images travel as assets or data URIs; deflate packages, tracked changes, fields and content controls read | U |
| EC-LSS-31 | Inline code with leading/trailing/only spaces and backticks through Markdown | Round-trips exactly (CommonMark padding), never moves the space out of the mark or drops an all-space span | U,P |
| EC-DCX-03 | Hostile DOCX on import: DOCTYPE/entities, deep nesting, zip bomb, path traversal, missing main part, CRC corruption, unsafe link targets, garbage numbering | Refused with `E_SCHEMA`/`E_LIMIT` before any expansion, or degraded safely; unsafe links dropped and reported | U |
| EC-IMP-01 | CSV parse/export fuzz: separators, quotes, line breaks, edge whitespace, Unicode, lone `;`/tab cells, garbage input | `parseCsv` never throws; export → parse is exact; the delimiter is sniffed from unquoted characters of the first record; the formula guard holds | P |
| EC-IMP-02 | DOCX byte corruption/truncation and random WordprocessingML | Imports to a document the editor accepts, or fails with a `MuharrirError`: never a raw `RangeError`/`TypeError` | P |
| EC-IMP-03 | ZIP reader (core, lossless bundles) with corrupt offsets, truncation, random bytes | Entries or a `MuharrirError`; local-header and central-directory offsets are bounds-checked | P |
| EC-IMP-04 | XLSX byte corruption/truncation | Imports or fails with a `MuharrirError` | P |
| EC-DCX-04 | Table → CSV and CSV → table | RFC 4180 quoting incl. commas, quotes, newlines and Arabic; `= + - @` cells guarded against formula injection (numbers untouched); BOM/`;`/tab input; ragged rows padded; row/column caps | U |
| EC-XLS-01 | Read an Excel workbook: shared/rich/inline strings, numbers, booleans, sparse cells, DEFLATE parts | Every visible sheet becomes a heading + table; columns stay in place; our own export re-imports | U |
| EC-XLS-02 | Dates (serials by number format, 1900 leap bug, 1904 system) | ISO text without a time zone; numeric formats stay numbers | U |
| EC-XLS-03 | Formulas, merged cells, hidden sheets, caps, hostile packages | Cached values kept (formulas never evaluated or kept), losses reported, caps reported, DOCTYPE/traversal refused | U |
| EC-DCX-05 | Table → XLSX | One sheet, numbers as numbers, text as inline strings, never formulas; sheet name sanitized; column letters beyond Z | U |
| EC-DCX-06 | The same round trip in a real browser | Structure preserved in the live editor; export report empty for the profile | E |

## 42. Command palette and shortcuts dialog

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-PAL-01 | Open with `Mod-Alt-k`, type, `Enter` | Dialog with a focused combobox; the first match is active; the command runs on the editor's own selection after focus returns; `palette={false}` disables both | U,E |
| EC-PAL-02 | `Esc`, arrows, no match | `Esc` closes without running and restores focus and caret; arrows move the active option (wrapping); empty state announced | U,E |
| EC-PAL-03 | Headings as commands | "Go to “…”" entries; choosing one moves the caret there and scrolls it into view | E |
| EC-PAL-04 | Shortcuts dialog (`Mod-Alt-h`) | Generated from the keymap registry (rebinding and disabled features show up), grouped by feature, searchable, platform key names, localized names for toolbar actions | U,E |
| EC-PAL-05 | Palette and dialog in light/dark × en/ar | axe clean, RTL layout and Arabic strings, pictures of each | E |
| EC-PAL-06 | Matching | Label prefix > keyword prefix > substring; case, accents and Arabic diacritics folded | U |
| EC-PAL-07 | Arabic text in slash/palette matching | The fold keeps Arabic letters | U |

## 43. Documentation and recipes (`docs/recipes`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-DOC-01 | Build the documentation site | Every Markdown doc renders through the product's own pipeline (tables/code survive), no broken internal link, CSP-safe pages, no empty page | U |
| EC-REC-01 | The workspace recipe | The recipe embeds the example verbatim (drift fails CI), the file is ≤ 150 lines, autosave/outline/RTL/dark/DOCX round trip work in a browser | U,E |

## 44. Compliance enablers (`reliability.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-CMP-01 | Read-only watermark slot (`<Editor watermark>`) | Tiling label over the document while read-only (or always with `watermarkWhen="always"`); `aria-hidden`, no pointer events, never in the document or in exports; a label, not access control | E |

## 45. UI primitives: Tooltip and Sheet (`design-system.md`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-PRM-01 | `<Tooltip>`: hover, keyboard focus, press, `Esc` | Hover shows after the delay, focus-visible at once; hoverable (pointer may enter it), dismissible (`Esc`, press, click elsewhere); `aria-describedby`; never for touch; no wrapper element | E |
| EC-PRM-02 | `<Sheet>`: open, dismiss, swipe | Docked to the bottom with focus inside; `Esc`, backdrop and the close button dismiss and return focus; a long or fast swipe down on the handle closes it, a short one snaps back | E |
| EC-PRM-03 | Tooltip and Sheet in light/dark × en/ar | axe clean, RTL layout, pictures of each | E |

## 46. Links between notes, tags and due dates (`noteLink`, `tag`, `due`)

| ID | Scenario | Expected behavior | Test |
| --- | --- | --- | --- |
| EC-TAG-01 | `#tag` grammar: Arabic, nested, mid-word, digits first | After a space, a bracket or the line start; begins with a letter (Arabic too, also after a leading و ف ب ل ك as in `و#مراجعة`); `/` nests; `C#x`, `a#b`, `#1x` are not tags; a trailing `/_-` is left out | U |
| EC-TAG-02 | Typing a tag | No mark while the caret is at its end; marked once a space follows or the caret leaves the block | U |
| EC-TAG-03 | Editing a marked tag | The mark follows the text (renamed in place, removed when the `#word` breaks); only the touched blocks are read (O(edit)) | U |
| EC-TAG-04 | `#` inside code | Code blocks and inline code are never tagged | U |
| EC-TAG-05 | Opening a tag | Like links: a plain click while editing places the caret; Ctrl/Cmd-click, a read-only click or Mod-Alt-T calls `open(name)` | U |
| EC-TAG-06 | A tag typed before the tag scanner chunk has loaded | Nothing is fetched until the editor sees a `#`; edits made while it loads are remembered and marked when it comes, outside history | U |
| EC-DUE-01 | Due words in English and Arabic | `@tomorrow`, `@بكرة`, `@next friday`, `@بعد 3 أيام`, `@2026-12-10`; the longest phrase that is a day (and its time: `@friday at noon`); names and emails are not due dates | U |
| EC-DUE-02 | `@date` on a checklist item | Marked `due` (resolved `YYYY-MM-DD`, written words) once finished, `<time datetime>` with the formatted day as its title; in a paragraph it stays text; due and tag marks carry `dir` from their first strong letter (`@2026-12-10` stays left to right in Arabic) | U |
| EC-DUE-03 | "@tomorrow" written yesterday | The day is fixed when written and kept while the words are unchanged; changed words are read again | U |
| EC-DUE-04 | `insertDue` (the `@` menu's date pick on a task, Mod-Alt-D) | Inserts `@words` with the due mark on a checklist item; refuses elsewhere | U |
| EC-DUE-05 | A due date typed before the due scanner chunk has loaded | Fetched on the first `@`; the task lines typed meanwhile are marked when it comes | U |
| EC-DUE-06 | A host labels due chips (`label(date, raw)`) | The chip shows the label (its own direction); the text stays as typed for Markdown, copy and undo; `<time datetime>` stays; arrows step over a chip and Backspace or Delete takes it whole | U |
| EC-DUE-07 | Midnight, or a new date style | `refreshDue()` draws every chip again from `label`, outside history | U |
| EC-DUE-08 | `insertDue()` with no words, or a pick from the `@` menu | Writes `@YYYY-MM-DD` with `raw` the same day; a pick writes its words (`text`), and `raw` keeps them; a value may carry a time | U |
| EC-DUE-09 | "@بكرة", "@بكرا ٥ العصر" typed on a task | `raw` is the words as typed, `date` their value (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`); edited words are read again | U |
| EC-DUE-10 | Enter after "@tomorrow " or "@بكرة " on a task | The words became a due chip, so the `@` menu has closed and Enter makes a new checklist item (also when space and Enter arrive before the menu re-renders); "@next fri", not a date yet, keeps the menu; Escape closes it at any time | U |
| EC-DUE-11 | `due` without `tag`, `tag` without `link` | The editor builds and marks its words (`excludes` names only marks the editor has, and the mark itself) | U |
| EC-DUE-12 | Dates and times of a task line, as a list of cases | Every case of the shared date list (`packages/core/tests/fixtures/date-phrases.json`, 195 lines) reads the same day, time and spans; "next <day>" is the day in next week and numeric dates follow the reader's order (documented deviations) | U |
| EC-DUE-13 | English and Arabic words, colloquial and formal | today/tod/tonight, tom/tmr/tmrw/tmw, yesterday, day after tomorrow, weekday short and full names, next/this, in 3 days, 3d, 2w, next week/month, weekend, end of month, dec 10, 10 dec, Dec 10 2027, ISO, 12pm, 9:30, 21:00, noon, midnight, morning/evening; اليوم، الليلة، بكرة/بكره/بكرا/باكر، غدا، الغد، غدوه، بعد بكرة، أمس، weekdays with and without ال, الجاي/القادم، بعد ٣ أيام، بعد يومين، الأسبوع الجاي، آخر الشهر، الساعة ٥، ٥ العصر، الظهر، المغرب، الصبح، الفجر، بالليل، ص/م; mixed digits; hamza, taa marbuta, alef maqsura, tatweel, case and diacritics folded; "12/10" follows the reader's order, both days when unknown | U |
| EC-DUE-14 | Words that can grow, and words that are sure | A day without a full clock can grow ("tue" then "5pm"); only words that cannot be read another way are sure (tomorrow, بكرة, next tue, on friday, يوم الخميس, 5pm); "Tom", "sat", "sun", "wed", "may" are not | U |
| EC-DUE-15 | "@tue " then "5pm " | The chip takes the time typed right after it once finished (`@tue 5pm`, `T17:00`); also Arabic (`@الخميس ٥ العصر`) | U |
| EC-DUE-16 | "Call mom tomorrow " on a checklist item, no `@` | Sure words become a chip on Space (the `autoDetect` option, on by default, a getter for a live setting); prose ("Tom sat down", "tomorrow's") never does; never in a paragraph; old text is never chipped behind one's back | U |
| EC-DUE-17 | Backspace right after a chip was made | Turns it back into the words as typed (like undoing an autocorrect), its own undo step, and the words stay text; later Backspace or Delete takes the whole chip, Undo brings it back | U |
| EC-DUE-18 | Escape in the `@` menu | Closes it and leaves the words as text for good (a later space does not make a chip), en and ar | U |
| EC-DUE-19 | A due with a time | Stored as local wall time `YYYY-MM-DDTHH:mm` (no zone) in `<time datetime>`, handed to `label`; a broken time is dropped on load | U |
| EC-DUE-20 | A click on a chip (the date popover), `updateDue` | A month starting on the reader's first day, four tiles (Today, Tomorrow, Weekend, Next week) in fixed places, never on one day (a collision moves a tile's date on a day at a time), each with its date beneath and only the chip's day highlighted (`quickDays`, case table in `due-dates.md`), a typed time read like chips ("5pm", "17:30", "٥م", "الساعة ٥") its reading a quiet hint inside the field at the end side, with quick times and No time (a fifth chip when the row is wide enough, else a bar, by width not language; no stock time input), and Remove; it keeps 12px inside the viewport and flips above when there is no room; a change rewrites the value and the words together (`@2026-12-10 09:30`, read back the same) | U |
| EC-DUE-21 | Copying a chip | The editor's own clipboard keeps the chip; plain text elsewhere reads the label (or the words without one) | U |
| EC-DUE-22 | Arrows over a chip in a right-to-left line | ArrowLeft moves forward over the whole chip, ArrowRight back | U |
| EC-DUE-23 | An IME composition (Arabic keyboards) | Nothing becomes a chip while composing; the key after the composition finishes it | U |
| EC-DUE-24 | The `@` menu on a checklist item | First row: a live preview of what the words mean ("Tomorrow · Sun, Dec 6", the time too), then quick picks narrowed by the words; "12/10" in an unknown order shows both days; a lone `@` offers at least four days; dates use the host's `dateLocale` (its digits); Enter picks the active row | U |
| EC-NLK-01 | A link chip | Atom with `noteId`, optional `blockId`, cached `title`; the host's address on an `<a>`; plain text and Markdown keep the title (`[[title]]`) | U |
| EC-NLK-02 | The target note is renamed | `refreshNoteTitles` rewrites only stale titles, out of the undo history | U |
| EC-NLK-03 | Opening a link | A click opens (it has no caret inside), Ctrl/Cmd or middle click asks for a new tab, Enter opens a selected chip | U |
| EC-NLK-04 | Hostile stored links | A bad id becomes empty (shown struck through), a bad block id is dropped, the title is cut at 300 | U |
| EC-NLK-05 | `[[` and Mod-Alt-L | Both open the `[` trigger with a `[` query, which the React picker reads; a space first when mid-word | U |
| EC-NLK-06 | The `[[` picker (React) | Rows are the host's notes, then "New note “…”" when the host can create one and no note has exactly that title; a pick replaces the typed `[[query` with the chip | U |
| EC-NLK-07 | Picking a link where text follows | One space after the chip to type on; none when a space or punctuation already follows (never two spaces); closing punctuation typed next takes that space | U |
| EC-BLK-01 | Copy link to block (block menu, Mod-Alt-Shift-L) | The caret's (or the given) block id and the host's `blockHref` go to the host's `copy`; refused without them | U |

## 47. Toolbar fit and focus (`design-system.md`)

| ID | Case | Expected | Tests |
| --- | --- | --- | --- |
| EC-TLB-01 | The fixed toolbar in a narrow container | It never wraps: what does not fit collapses, from the end, into one trailing "more" button (menus stay); the collapsed items work from its menu, in order, with their shortcuts and pressed state; no divider leads, trails or doubles up; right-to-left mirrors | E |
| EC-TLB-02 | Keyboard on the toolbar with items collapsed | Arrow keys rove over the visible controls and the "more" button only; collapsed controls are out of the tab order and the accessibility tree | E |
| EC-TLB-03 | Focusing a text input in a popover (link address, find) | One calm focus ring: the border turns accent and thickens by a hairline; no second ring around it | E |
| EC-TLB-04 | A recent or custom swatch that would make the text hard to read | A small half-filled disc on the swatch's corner in neutral ink (not an orange dashed ring); the swatch's accessible label says why | E |
