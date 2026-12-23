# Security

The editor cleans what it loads and what people paste. It runs in the browser, though, and anyone can send your server a request without it. This page lists what the server must check.

## Check every document you save

Load it through the content engine and store the result, not the request:

<!-- host:
declare const currentUser: (req: Request) => Promise<{ id: string } | null>;
declare const mayEdit: (userId: string, docId: string) => Promise<boolean>;
declare const store: (docId: string, json: object) => Promise<void>;
-->
```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks", limits: { maxJsonBytes: 2_000_000 } });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser(req);
  if (!user || !(await mayEdit(user.id, id))) return new Response("Forbidden", { status: 403 });
  try {
    const { json, status } = engine.load(await req.text());
    if (status === "newer" || status === "failed") return new Response("Update first", { status: 409 });
    await store(id, json);
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Not a valid document", { status: 400 });
  }
}
```

The engine keeps only the nodes, marks and attributes it knows. Script addresses are removed from links and images. Use the same preset and features as the editor, or parts of the document will be dropped.

`status` is `newer` when a newer version of Muharrir wrote the document. Refuse it, because an older server cannot store it without losing the new parts.

## Modes are not permissions

`mode="readOnly"`, locked blocks and `commentOnly` guide the person at the screen. They do not stop a request. The same is true of `can()` in the comment and database stores: it hides buttons. Check the person's rights in every route.

## Rendering

`<Content>` and `engine.toHTML` check the document before they make HTML. An address that runs a script never comes out, and an unknown block leaves only its text. Call `engine.load` first anyway: that also brings an older one up to date and tells you what was wrong with it.

```ts
import { createContentEngine } from "@muharrir/core";

const engine = createContentEngine({ preset: "blocks" });
export const render = (stored: string) => engine.toHTML(engine.load(stored).json);
```

If you change that HTML afterwards, or join it with text from somewhere else, cleaning it is your job.

Do not store HTML from the browser and show it to others. Store the JSON and make the HTML on the server.

## Uploads

- Sign one request for one file, for a short time. Storage keys never go to the browser.
- Check the size and type again when you sign. The browser's checks are there to help people, not to protect you.
- Put uploads under a path that belongs to the person, and serve them from another domain than your app.

[Uploads to R2](../recipes/uploads-r2.md) has a complete route.

## Bookmarks and other pages your server reads

A bookmark makes your server open an address that a person typed. Check it first:

```ts
import { isPublicFetchUrl } from "@muharrir/core";

isPublicFetchUrl("http://169.254.169.254/"); // false
isPublicFetchUrl("https://example.com/post"); // true
```

This looks at the address only. A public name can still lead to a private machine, so check the address again after the DNS lookup and after every redirect.

## AI

The key for the model stays on your server, behind a route of yours. `createAiProxy` from `@muharrir/ai/server` checks the person, the model and the rate. See [AI and agents](ai.md).

Treat the text of a document as data. It can hold instructions that someone else wrote. Give an agent only the tools it needs, and check the permissions inside each tool.

## Live editing

The server decides who can read and who can write a document, for each connection. A person who may only read must not be able to send changes. Checking the finished document again when you store it is a good habit here too.

## Company rules

The `policy` option can stop copying, exporting, uploading or AI, hide personal data in exports and report each action. It is a help for honest people. See [Enterprise policy](../recipes/enterprise-policy.md).

## More

- [Strict CSP](../recipes/csp.md)
- [Media, uploads and embeds](media.md)

No outside company has reviewed the security of Muharrir yet.
