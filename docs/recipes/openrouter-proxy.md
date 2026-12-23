# OpenRouter proxy

The assistant talks to a route on your server, never to OpenRouter itself. The route checks the person, limits the models and the rate, adds the key and streams the answer back.

`createAiProxy` is that route in one function. It takes a `Request` and returns a `Response`, so it runs in Next.js, in Convex, in Cloudflare Workers and in Node 20 or newer.

<!-- host:
declare const getToken: () => Promise<string>;
declare const verifyToken: (header: string | null) => Promise<string | null>;
-->

## The route in Next.js

```ts
// app/api/ai/route.ts
import { createAiProxy } from "@muharrir/ai/server";
import { auth } from "@clerk/nextjs/server";

export const POST = createAiProxy({
  apiKey: () => process.env.OPENROUTER_API_KEY,                 // server env only
  authenticate: async () => {                                    // your own session check
    const { userId } = await auth();
    return userId ? { userId } : null;
  },
  allowedModels: ["<fast-model>", "<quality-model>", "<tool-capable-model>"], // you choose; there is no default
  rateLimit: { limit: 30, windowMs: 60_000 },                    // per person
  maxTokensCap: 4096,
  appName: "My app",
});
```

## The route in Convex

```ts
// convex/http.ts
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { createAiProxy } from "@muharrir/ai/server";

const proxy = createAiProxy({
  apiKey: () => process.env.OPENROUTER_API_KEY,
  authenticate: async (req) => {
    const userId = await verifyToken(req.headers.get("authorization")); // your own check
    return userId ? { userId } : null;
  },
  allowedModels: ["<model>"],
});
const http = httpRouter();
http.route({ path: "/ai", method: "POST", handler: httpAction(async (_ctx: unknown, req: Request) => proxy(req)) });
export default http;
```

`verifyToken` is yours. It checks the token and returns the id of the person, or `null` to refuse.

## What it takes care of

- It passes on only the fields it knows, and always asks for a stream.
- `max_tokens` is limited to `maxTokensCap`.
- The token of the person is replaced by the key. The key is never in an answer.
- When OpenRouter refuses the key, the person sees a 502 and not a sign-in error.
- `Retry-After` is kept, so the editor knows when to try again.

The rate limit counts in the memory of one server. If you run several, put a shared limit in front.

## The editor

```tsx
import { openRouter, AIAssistant, AIToolbarButton, AISuggestionsToggle } from "@muharrir/ai";
import { Editor, Toolbar } from "@muharrir/react";

const provider = openRouter({
  endpoint: "/api/ai",
  getAuthToken: () => getToken(),                                // a short-lived token of your app
  models: { ghost: "<fast-model>", menu: "<quality-model>", agent: "<tool-capable-model>" },
  fallbackModels: { menu: ["<alt-model>"] },
});

<Editor preset="blocks">
  <AIAssistant provider={provider} ghost={{ idleMs: 800, maxCallsPerMinute: 20 }} agent={{ autoApply: false }}>
    <Toolbar><AIToolbarButton /></Toolbar>
    <AISuggestionsToggle />
  </AIAssistant>
</Editor>
```

You can choose a model for each job. `ghost` is for suggestions while typing, so pick a fast one. `agent` needs a model that can use tools.

- `Tab` accepts a suggestion, `Mod+→` accepts one word, `Esc` hides it. `<AISuggestionsToggle>` lets each person turn suggestions off.
- `Mod+J` opens the menu. The answer appears in a preview, and the document changes when the person accepts it.
- `Mod+Shift+J` opens the agent. With `autoApply: false` each change waits for a yes. A whole run is one undo step.

`openRouter` refuses an address at openrouter.ai, so the key cannot end up in the browser by accident.

See [AI and agents](../guide/ai.md) for your own actions, tools and providers.

## Without a key

`scriptedProvider([{ text: "A shorter sentence." }])` answers from a list. Use it in demos and tests.

The proxy has been tested against a local copy of the protocol. It has not been run against the live service.
