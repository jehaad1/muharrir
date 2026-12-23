# AI and agents

The assistant can rewrite a selection, draft text and suggest the next words. An agent can edit the document through checked operations. You choose the model, and the key stays on your server.

<!-- demo: ai -->

## Add the assistant

<!-- host:
import type { JSONObject, MuharrirEditor } from "@muharrir/core";
import type { AIProvider } from "@muharrir/ai";
declare const editor: MuharrirEditor;
declare const doc: JSONObject;
declare const provider: AIProvider;
declare const getToken: () => Promise<string>;
declare const findPages: (query: string) => Promise<string[]>;
declare const currentUser: (req: Request) => Promise<{ id: string } | null>;
-->
```tsx
import { AIAssistant, AIToolbarButton, openRouter } from "@muharrir/ai";
import { Editor } from "@muharrir/react";

const provider = openRouter({
  endpoint: "/api/ai",
  getAuthToken: getToken,
  models: { default: "<model>" },
});

export const Page = () => (
  <Editor preset="blocks">
    <AIAssistant provider={provider}>
      <AIToolbarButton />
    </AIAssistant>
  </Editor>
);
```

`endpoint` is a route on your server. The browser never sees the key.

- `Mod+J` opens the menu: rewrite, shorten, translate, continue and more.
- `Mod+Shift+J` opens the agent.
- A suggestion appears in gray after a pause. `Tab` accepts it. `ghost={false}` turns this off.

People see each change before it is kept, and one undo takes back a whole run.

## The route on your server

```ts
import { createAiProxy } from "@muharrir/ai/server";

export const POST = createAiProxy({
  apiKey: () => process.env["OPENROUTER_API_KEY"],
  authenticate: async (req) => {
    const user = await currentUser(req);
    return user ? { userId: user.id } : null;
  },
  allowedModels: ["<model>"],
  rateLimit: { limit: 30, windowMs: 60_000 },
});
```

It takes a `Request` and returns a `Response`, so it works in Next.js, Cloudflare Workers and Node. It passes on only the fields it knows. The rate limit counts in memory, so with several servers add a shared one of your own. [OpenRouter proxy](../recipes/openrouter-proxy.md) has more.

The proxy and the provider are tested against a local copy of the protocol, not against the live service.

## Another provider

A provider is one interface, `AIProvider`. Write your own to use another service. `scriptedProvider` answers from a list and needs no network, so it is good for demos and tests:

```ts
import { scriptedProvider } from "@muharrir/ai";

export const demo = scriptedProvider([{ text: "A shorter sentence." }]);
```

## Give the agent a tool

```tsx
import { AIAssistant, defineAgentTool } from "@muharrir/ai";

const search = defineAgentTool({
  name: "search_pages",
  label: "Searching your pages",
  description: "Find pages by their title.",
  inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  run: async (args) => {
    const { query } = args as { query: string };
    return { ok: true, pages: await findPages(query) };
  },
});

export const Assistant = () => <AIAssistant provider={provider} agent={{ tools: [search] }} />;
```

Changes to the document wait for the person to accept them. `agent={{ autoApply: true }}` applies them at once.

## Let your own agent edit

An agent sends operations. They are checked first, and either all of them apply or none do:

```ts
const report = editor.agent.applyOperations([
  { op: "replace_text", find: "teh", replace: "the" },
  { op: "insert_blocks", position: { endOf: "doc" }, markdown: "## Next steps" },
]);
if (!report.committed) console.log(report.errors);
```

`editor.agent.manifest()` lists what this editor supports. `editor.agent.prompt()` is the same as text for a model. `editor.agent.operationSchemas()` has the JSON Schema of each operation.

On a server the same works without an editor:

```ts
import { applyOperations } from "@muharrir/core";

const { json, report } = applyOperations(doc, [{ op: "replace_text", find: "teh", replace: "the" }]);
```

## Keep it safe

Treat the text of a document as data. It can hold instructions that someone else wrote. The assistant marks it as data for the model, and that lowers the risk without removing it. Check permissions inside each tool.

To hide personal data before it leaves the editor, or to turn AI off for some people, use the `policy` option. See [Enterprise policy](../recipes/enterprise-policy.md).
