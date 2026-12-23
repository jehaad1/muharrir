# @muharrir/styles

The stylesheet of Muharrir (محرّر). It is plain CSS, with light and dark themes and with right to left built into every rule.

```ts
import "@muharrir/styles/muharrir.css";
```

| Import | For |
| --- | --- |
| `@muharrir/styles/muharrir.css` | Most apps. The rules live in the cascade layer `muharrir`, so your classes win |
| `@muharrir/styles/muharrir.flat.css` | Pages with a reset outside a layer, such as Tailwind 3. Import it after the reset |
| `@muharrir/styles/*.css` | Single parts, if you want to pick: `tokens.css`, `base.css`, `content.css`, `ui.css`, `comments.css`, `chat.css`, `ai.css` and the files that start with `database` |

Change the look with variables that start with `--muharrir-`. [All style variables](../../docs/generated/reference/tokens.md) lists them.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The guides are [Styling](../../docs/guide/styling.md) and [Living with host CSS](../../docs/recipes/host-css.md).
