# @muharrir/ai

The assistant for Muharrir (محرّر): rewrite a selection, draft text, suggest the next words, and let an agent edit the document through checked operations. The key of the model stays on your server.

<!-- host: declare const session: { getToken(): Promise<string> }; -->
```tsx
import { Editor } from "@muharrir/react";
import { AIAssistant, AIToolbarButton, openRouter } from "@muharrir/ai";

const provider = openRouter({
  endpoint: "/api/ai",                        // a route on your server
  getAuthToken: () => session.getToken(),     // a short-lived token of your app
  models: { default: "<model>" },   // you choose; there is no default
});

<Editor preset="blocks">
  <AIAssistant provider={provider} ghost={{ idleMs: 400, minChars: 12 }}>
    <AIToolbarButton />
  </AIAssistant>
</Editor>;
```

- `@muharrir/ai/server` has `createAiProxy`, the route that checks the person, limits models and rate, and adds the key.
- People see a change before it is kept. One undo takes back a whole run.
- `defineAIAction` and `defineAgentTool` add your own actions and tools.
- `scriptedProvider` answers from a list, for demos and tests.

It is tested with scripted answers and a local copy of the protocol, not against the live service.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The guide is [AI and agents](../../docs/guide/ai.md), and [OpenRouter proxy](../../docs/recipes/openrouter-proxy.md) has the server side.
