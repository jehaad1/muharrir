# Accessibility

The target is WCAG 2.2, level AA. This page says what is checked and what is not. It is not a conformance claim.

Nobody has yet gone through the editor with a screen reader (NVDA, JAWS, VoiceOver, TalkBack). Automated checks cannot replace that.

## What is checked

| What | How |
| --- | --- |
| axe-core, WCAG A and AA rules | In the browser tests: pages, open menus, dialogs, tables, media, comments, AI panels and database views, in light and dark, in English and Arabic |
| Contrast | The palette is generated, and a gate stops it if a pair is below the limit. See [`design-system.md`](design-system.md) |
| Keyboard | Browser tests for the toolbar, menus, tables, databases, dialogs and leaving the editor |
| Touch targets | 44 pixels in the docked toolbar, checked at phone size |
| Reduced motion, forced colors | In the styles. Motion is also tested |

The rule `region` is off for floating menus, because they are not part of the page's landmarks.

## Rules we follow

- Every control has a name. Icons are hidden from assistive technology.
- State has an attribute and not only a color: `aria-pressed`, `aria-checked`, `aria-selected`.
- A toolbar is one stop for `Tab`. Arrows move inside it, mirrored from right to left. Controls that cannot act use `aria-disabled` and stay reachable.
- In a document `Tab` indents. `Esc` and then `Tab` leaves the editor.
- Every drag has a way with the keyboard or a click.
- Closing a menu or dialog returns the focus to where it was.
- One polite live region announces results, moves, uploads and errors. AI text is announced once, when it is finished.
- Database tables use the grid pattern. A chart has a table with the same numbers.
- Missing alt text, skipped heading levels, empty links and tables without a header are reported by the accessibility check of the editor.

## Not checked, or open

- Screen readers, on any platform.
- Real devices, large system fonts and external keyboards on tablets.
- Text spacing as in WCAG 1.4.12.
- Pronunciation and reading order of mixed Arabic and English.
- Accepting a suggestion while typing needs a keyboard. There is no touch control for it.
- Captions for audio and video are up to the author. There is no interface for caption tracks.

## A pass by hand

If you want to help, this is the most useful thing to test. Write down the device, the browser and the screen reader.

1. Read a page with headings, lists, a table and a callout.
2. Type, make text bold, undo.
3. Use the toolbar, the slash menu, mentions and the command palette.
4. Move through a table and a database.
5. Open comments and the AI panel.
6. Do the same with Arabic content.
