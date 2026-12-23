# Arabic and right to left

Arabic is built in: the menus, the direction of each block, the digits and the search. Arabic and English mix freely in one document.

<!-- demo: arabic -->

## Language and direction

```tsx
import { Editor } from "@muharrir/react";

<Editor locale="ar" />;
```

`locale` sets the language of the menus and the direction of the frame. English and Arabic are built in.

Each block finds its own direction from its text. People can also set the direction of a block in its menu. To force one for all blocks, pass `dir="rtl"` or `dir="ltr"`.

The small editors in `@muharrir/react/profiles` know English only, to stay small. Give them the language:

```tsx
import { LOCALES } from "@muharrir/core";
import { MiniEditor } from "@muharrir/react/profiles";

<MiniEditor locale={LOCALES.ar} />;
```

## Digits

Numbers in lists are 1, 2, 3. For ١، ٢، ٣ pass `numerals="arab"`. The stored text does not change.

```tsx
import { Editor } from "@muharrir/react";

<Editor locale="ar" numerals="arab" />;
```

## Fonts

The editor uses the fonts of the system. Name an Arabic font you like after the Latin one, and the browser picks per letter:

```css
.muharrir-root {
  --muharrir-font-sans: "Inter", "IBM Plex Sans Arabic", system-ui, sans-serif;
}
```

## Search

Find ignores diacritics and joins forms of the same letter: a search for `محمد` finds `مُحَمَّد`. The same is true for menus. See [Search](search.md).

## Published pages

`<Content>` keeps the direction of each block. Set `lang` too, so browsers and screen readers know the language:

<!-- host:
import type { JSONObject } from "@muharrir/core";
declare const doc: JSONObject;
-->
```tsx
import { Content } from "@muharrir/react/ssr";

export const Published = () => <Content content={doc} lang="ar" dir="rtl" />;
```

## Another language, or your own words

A locale is an object of messages. Start from English and translate:

```ts
import { LOCALES } from "@muharrir/core";

const german = {
  ...LOCALES.en,
  locale: "de",
  messages: { ...LOCALES.en.messages, "slash.empty": "Nichts gefunden" },
};
```

Pass it as `locale={german}`. You can change a few words of a built-in language the same way. A key that does not exist is a type error.

## What has been checked

Layout is checked in both directions with pictures and tests. The Arabic words have not been reviewed by a native editor yet.
