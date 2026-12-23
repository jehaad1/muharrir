# Platforms

## 1. Support

| Target | Notes |
| --- | --- |
| React | 18.3 and 19 |
| Next.js | 14, 15 and 16, App Router and Pages Router |
| Vite and other bundlers | Plain import. The packages are ES modules only |
| Expo | DOM components (`'use dom'`), experimental. Tested in a browser that imitates a phone, not on devices |
| React Native views | Not supported. Use the Expo component |
| Node | 20 and later, for the engine without a page |
| Browsers | The code needs cascade layers, container queries and `:where`: Chrome and Edge 111, Safari 16.4, Firefox 115. The browser tests run in Chromium and WebKit |

## 2. Packages

ES modules only, with types beside the code. Publishing two formats would allow two copies of a React context in one page. The CSS is a separate package and has no global selectors: everything is under `.muharrir-root`.

All `@tiptap/*` and `prosemirror-*` packages are pinned to one version. Two copies of ProseMirror in one page break the schema.

## 3. Next.js

`<Editor>` draws the content as static HTML on the server and during hydration. Then the live editor takes its place. Both use the same classes, so nothing moves. `ssr="none"` turns it off.

`@muharrir/react/ssr` exports `<Content>` without hooks and contexts. A server component that uses it sends no editor code. The main entry is a client module.

`tests/next` builds the two examples, serves them and checks the server HTML, the hydration, the layout shift and the scripts.

## 4. Expo DOM components

Props are JSON, and functions become async native actions. That decides the design:

- **Uploads.** `signUpload` runs on the native side, where the session is. The file is sent from the webview, which can report progress.
- **AI.** A stream cannot cross the bridge, so the webview calls your proxy itself with a token from `getAuthToken()`.
- **Handle.** Calls return nothing. `requestSnapshot(id)` answers with a `snapshot` event.
- **Documents.** Keep the component mounted and change `documentKey`. Starting a webview is slow, and this pays for it once.
- **Keyboard.** The toolbar is docked with `visualViewport`. iOS keeps the layout height under the keyboard and Android changes it, so the inset is measured.
- **Safe area.** Pass the insets as a prop. Webviews do not always know them.

`unstable_useExpoModulesBridge` is not used, because it would let web code call native modules.

What has not been checked on a phone: keyboards for Arabic, dictation, the share sheet, and the upload rules of a storage bucket for the webview's origin.

## 5. Without React

`createEditor` and `createContentEngine` from `@muharrir/core` load, check, convert and edit documents in Node and in workers. Reading HTML needs a DOM. Everything else does not.

## 6. Browser features and fallbacks

| Feature | Used for | Without it |
| --- | --- | --- |
| `Intl.Segmenter` | Words and characters | A simpler split |
| `visualViewport` | Docking above the keyboard | The window size |
| `requestIdleCallback` | Work that can wait | A timer |
| Web Locks | One tab writes | An election through storage |
| `navigator.clipboard` | Copy buttons | The copy command |

## 7. Shadow DOM and iframes

`<Editor shadow={{ styles: [css] }}>` draws into an open shadow root. Styles are adopted, or added as a `<style>` element. `@font-face` must stay in the document.

Overlays are added to the shadow root itself. Focus comes from the root of the node and not from `document.activeElement`, and clicks outside are found with `composedPath()`, because the browser reports the host as the target.

The tests cover this in Chromium. Editors inside an iframe are not tested.

## 8. Host CSS

Layered CSS survives a reset in a lower layer, such as the one in Tailwind 4. A reset outside any layer (Tailwind 3, normalize.css) beats every layered rule, whatever its specificity. For those hosts there is `muharrir.flat.css`: the same rules without layers, imported after the reset.

The stylesheet never depends on the browser's defaults: list markers, bold, headings and button padding are all set. `tests/e2e/host-css.spec.ts` checks the computed styles under several resets. The recipe is [host CSS](../recipes/host-css.md).
