# Enterprise policy

The `policy` option can stop an action, record it and hide personal data. It has three functions, and each one you leave out allows everything.

```ts
import { composePolicies, createRedactor, PII_RULES, type Policy } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const noExternalPaste: Policy = {
  decide: (ctx) =>
    ctx.action === "paste" && ctx.detail === "external" ? { deny: "Pasting from outside is disabled for this workspace." } : true,
};

const dlp: Policy = {
  decide: (ctx) => {
    if (ctx.action === "upload" && (ctx.size ?? 0) > 20 * 1024 * 1024) return { deny: "Files over 20 MB are not allowed." };
    if (ctx.action === "embed" && !/^https:\/\/(www\.)?youtube\.com\//.test(ctx.detail ?? "")) return { deny: "Only YouTube embeds are allowed." };
    return true;
  },
  // Never holds text from the document. Send it to your log.
  audit: (e) => navigator.sendBeacon?.("/audit", JSON.stringify({ at: e.at, action: e.action, allowed: e.allowed, reason: e.reason })),
};

// Hides email addresses, card numbers, IBANs and phone numbers: `[redacted:email]`
const redaction = createRedactor(PII_RULES, ["ai", "export", "log"]);

<Editor policy={composePolicies(noExternalPaste, dlp, redaction)} />;
```

## Stop an action

`decide` is asked before `copy`, `cut`, `paste`, `export`, `drop`, `upload`, `embed` and `ai`. `detail` is the format, the file type, the address or the source of the paste. `size` is in bytes. The document itself is never passed in.

Return `true`, or `{ deny: "a reason" }`. The person sees the reason.

## Record it

`audit` receives each decision with a time. It holds no text. What happens to the record is up to you.

## Hide personal data

`redact` changes text on its way out:

- For `export`, it is used by `getHTML()`, `getMarkdown()` and `getText()`. `getJSON()` is your stored document and stays exact. Use `redactDoc` on it before you make a Word file.
- For `ai`, it is used on what is sent to the model, and on the answers of tools.
- For `log`, it is used on diagnostics.

Copying is not changed, because a cut and a paste inside the editor must not lose text.

## Several policies

`composePolicies(a, b)` joins them. Everyone must allow an action, and the changes of `redact` run in order.

## What it cannot do

It runs in the browser. It helps people keep the rules, and does not stop someone who wants to break them. It does not look inside uploaded files. Do that where you sign the upload. [Security](../guide/security.md) has what the server must check.

## Test it

A policy is a plain object:

```ts
import { createPolicyGuard, type Policy } from "@muharrir/core";

const policy: Policy = { decide: (ctx) => (ctx.action === "export" ? { deny: "Exports are off" } : true) };
console.log(createPolicyGuard(policy).check({ action: "export" }));
```
