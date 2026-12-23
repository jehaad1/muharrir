# Strict CSP

What the editor needs from a Content-Security-Policy, and what it does not. The results come from a test in Chromium that records every violation.

## In short

| Directive | What to allow |
| --- | --- |
| `script-src` | Nothing for the editor. It never uses `eval`, `new Function`, `document.write` or `srcdoc` |
| `style-src-elem` | Your own stylesheets. `@muharrir/styles` is a normal file |
| `style-src-attr` | `'unsafe-inline'` if you use tables. Otherwise nothing |
| `img-src`, `media-src`, `connect-src` | The addresses of your uploads and your AI route |
| `frame-src` | The sites whose embeds you allow |

## Tables

A table writes its column widths and the alignment of its cells as inline styles. A policy with `style-src-attr 'none'` blocks them. Allow `style-src-attr 'unsafe-inline'`, or turn tables off.

Everything else is placed through the style object in script, which this directive does not cover. Typing, menus, toolbars and the command palette wrote no inline style in the test.

## Trusted Types

The library does not write to `innerHTML` itself. `<Content>` and the server-rendered view of `<Editor>` give React a string of HTML that was made from the checked document. If your policy has `require-trusted-types-for 'script'`, create one default policy in your app:

<!-- host: declare const trustedTypes: { createPolicy(name: string, rules: { createHTML(html: string): string }): unknown }; -->
```ts
trustedTypes.createPolicy("default", { createHTML: (html) => html });
```

It covers your whole app, so a policy that cleans the string again, for example with DOMPurify, is the safer choice.

Pasted and imported HTML never reaches the page as markup. The schema reads it first.

## Shadow root

`<Editor shadow={{ styles }}>` uses constructed stylesheets where the browser has them. Elsewhere it adds `<style>` elements, and a strict `style-src-elem` needs a hash for those.

## What was not tested

Firefox and WebKit, a page with Trusted Types enforced, and `style-src-attr` in blocking mode. The test only reported violations.
