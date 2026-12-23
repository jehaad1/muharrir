# Behavior

What happens on a key press, a click, a touch and a drag. If the code and this page disagree, one of them has a bug.

`Mod` is Command on a Mac and Control elsewhere. Start and end follow the direction of the text. All shortcuts are listed in [shortcuts](../generated/reference/shortcuts.md).

## 1. Who gets a key

The first one in this order that handles the key wins.

| Order | Who | Example |
| --- | --- | --- |
| 0 | An input method that is composing | Nothing else runs until it is done |
| 1 | An open menu | Arrows, Enter, Tab, Esc |
| 2 | The mode | Read-only blocks edits and allows moving, selecting, copying and finding |
| 3 | The place with its own rules | Child editor, code, table, toggle title |
| 4 | The features, from the inside out | Lists, quotes, headings |
| 5 | A selected block or a gap | |
| 6 | General shortcuts | Bold, find |
| 7 | The browser | Moving the caret, typing |

`editor.diagnostics.explainKey(event)` tells who handled a key and why.

## 2. Selection

There are carets, text ranges, selected blocks (one or several neighbors), table cells, and the gap cursor beside a block that has no text.

A selection is always valid. It is never inside a closed toggle. Changes from others move it along.

### 2.1 Selecting more and less

`Mod-A` selects the text of the block, then the container, then the document. `Mod-Alt-Shift` with the right and left arrows grows and shrinks the selection: word, sentence, block, container, document.

### 2.2 The way out with Esc

Each press does one step: close the open menu or stop the drag, select the block, select its parent, clear the selection.

`Tab` indents in documents. With a block selected it leaves the editor. So `Esc` and then `Tab` is the way out by keyboard.

## 3. Caret and scrolling

- The page scrolls only when the caret would leave the visible part, and then as little as possible. It never centers while you type.
- `scroll-padding-top` on the page names the height of a sticky header.
- After an operation the caret is where you would go on: after pasted text, in the block that was moved, in the block after the ones that were deleted.
- Undo restores the selection too.
- Text typed over a selection takes the marks of its first character.

## 4. Keys by place

### 4.1 Paragraphs and headings

| Key | What happens |
| --- | --- |
| Enter at the end | A new paragraph. It keeps direction, alignment, indent and line height, and not the colors (`inheritBlockColors`). Bold goes on. Links, comments and code do not |
| Enter in the middle | Splits. The second part of a heading becomes a paragraph (`headingSplit`) |
| Enter at the start | An empty paragraph above |
| Shift-Enter | A line break |
| Mod-Enter | A paragraph below. In chat it sends |
| Backspace at the start | First a heading becomes a paragraph. Then it joins the block before. A picture, table or toggle before it is selected and not deleted |
| Backspace in an empty block | Deletes it |
| Delete at the end | The same in the other direction |
| Backspace after a mention, date, emoji or equation | Deletes the whole thing |
| Tab, Shift-Tab | Indents and outdents, 0 to 8 (`tabMode`) |

### 4.2 Lists

| Key | What happens |
| --- | --- |
| Enter | A new item. A new task is not done. If the item has children, the new one becomes the first child (`listEnterWithChildren`) |
| Enter in an empty item | One level up, and at the top level out of the list |
| Backspace at the start | One level up, then a paragraph, then it joins. Children are never lost |
| Tab | Under the item before. The first item cannot, and that is announced |
| Shift-Tab | One level up |
| Mod-Enter | Ticks a task |
| Mod-Shift with up and down | Moves the item with its children |

### 4.3 Code

| Key | What happens |
| --- | --- |
| Enter | A new line with the same indent. The third empty line leaves the block (`exitOnTripleEnter`) |
| Mod-Enter | Leaves below |
| Tab, Shift-Tab | Indents and outdents the lines |
| Backspace at the start | An empty block becomes a paragraph. Otherwise nothing happens |
| Paste | Always plain text |

### 4.4 Quotes and callouts

Enter in an empty last line leaves the container. Backspace at the start of the first line unwraps it. Mod-Enter leaves below.

### 4.5 Toggles

| Key | What happens |
| --- | --- |
| Enter at the end of the title | Opens it and goes inside |
| Enter in the middle of the title | The rest moves inside |
| Backspace in an empty title | The toggle becomes plain blocks. What is inside stays |
| Mod-Enter | Opens and closes |
| Down from a closed title | Skips what is inside |
| Enter in an empty last line | Leaves the toggle |

### 4.6 Tables

| Key | What happens |
| --- | --- |
| Enter | A paragraph in the cell |
| Tab, Shift-Tab | The next and the previous cell. In the last cell Tab adds a row |
| Arrows | To the next cell at the edge of a cell, and out of the table at its edge |
| Backspace with cells selected | Empties them |
| Backspace at the start of a cell | Nothing. Cells never join |
| Mod-Alt with arrows | Adds a row or a column |
| Mod-Alt-Shift with arrows | Moves the row or the column |

### 4.7 Blocks without text

Pictures, embeds, dividers and others. The first Backspace beside one selects it and the second deletes it. Enter goes to the caption, opens the equation, or adds a paragraph below. Arrows go to the neighbors.

### 4.8 Captions

Enter goes to the next block. Shift-Enter breaks the line. `Esc` selects the picture.

### 4.9 Selected blocks

Up and down move the selection. With Shift they extend it. Mod-Shift with up and down moves the blocks. Mod-D duplicates them. Backspace deletes them in one undo step. Typing goes into the first one and deletes nothing.

### 4.10 Inline things

A mention or a date is one step for the caret. Enter opens a selected one. Typing after a link is not part of the link.

### 4.11 Characters that open a menu

`/` for blocks, `@` for people and dates, `:` for emoji, `[[` for links to notes, each only if the feature is on. They work at the start of a line or after a space, and not in code, equations or links, and not while an input method is composing. `Esc` closes the menu and leaves the text.

On a task, words for a day become a due date: `@tomorrow`, `@next friday 5pm`, and the same in Arabic. Backspace right after that turns it back into text. The rows `EC-DUE` in [`edge-cases.md`](edge-cases.md) have all rules.

### 4.12 Child editors

See [`nested-editors.md`](nested-editors.md).

## 5. Pointer

| Action | What happens |
| --- | --- |
| Click below the last block | The caret goes to the end, or to a new paragraph |
| Click on a picture or embed | Selects it |
| Double click | Selects the word, by the rules of the language |
| Triple click | Selects the text of the block and nothing of the next |
| Mod-click on a link | Opens it. A plain click places the caret |
| Drag from the margin | Selects whole blocks |
| Right click | Keeps the selection if it is inside |
| Press on a toolbar | The text keeps the focus |
| Click outside | Closes the menus of this editor |
| Hover | The handle comes after 80 ms and goes after 150 ms. It hides while you type |

## 6. Touch

A tap places the caret. A long press selects a word, as the system does it. The handle is in the docked toolbar: a tap opens the menu of the block and a drag moves it. A finger that moves before the long press is over scrolls the page. Nothing captures a swipe.

## 7. Drag and sort

### 7.1 What can be dragged

Blocks, items with their children, toggles with their content, rows and columns, files from the computer, and selected text.

### 7.2 Steps

Pressed, armed when the pointer has moved far enough, dragging, dropped or canceled. `Esc`, a right click, a lost pointer or a window that loses the focus cancels. A drop is one transaction. Canceling changes nothing. If someone else edits meanwhile, the drag goes on with the new positions.

### 7.3 Where it lands

The nearest gap by height. The distance from the start side chooses the depth in lists. A block cannot go into itself, a table cannot go into a cell, and an invalid place shows no line. Near the edge the page scrolls, faster toward the edge.

### 7.4 Without a pointer

Mod-Shift with up and down, and the block menu.

### 7.5 Sorting

A list or container can be sorted from its menu, a table by a column (`sortTable`). Sorting uses the rules of the language, puts empty values last and keeps the order of equal ones. A table with merged rows is refused with a message. It is one undo step.

## 8. Focus

`editor.focus()` keeps the selection. `focus("start")` and `focus("end")` move the caret. A menu that is driven by the text leaves the focus there. A panel with a field takes it and gives it back. Editors on one page do not affect each other.

## 9. Times and distances

| What | Value |
| --- | --- |
| Drag starts | 4 px with a mouse, 8 px otherwise |
| Long press | 250 ms |
| Handle appears, disappears | 80 ms, 150 ms |
| Toolbar over a selection | 250 ms of rest |
| Tooltip | 500 ms, at once on keyboard focus |
| Undo groups typing | 500 ms |
| `onChange` | After 400 ms of rest, at least every 5 s |
| Suggestions while typing | 800 ms |
| Find | 120 ms |
| Scrolling while dragging | 80 px from the edge, up to 1.2 px per ms |
