# AI and agents

`@muharrir/ai` adds suggestions while typing, a menu of actions and an agent to the editor. The setup is in the [AI guide](../guide/ai.md). This page explains the design.

## Part A: AI in the editor

### A.1 Shape

```
editor  <->  controller  ->  AIProvider  ->  your proxy  ->  a model
                |
          context from the document, with a budget
```

The key of the model never reaches the browser. `openRouter()` refuses an address at openrouter.ai: it talks to your endpoint with a token from `getAuthToken()`. Your endpoint holds the key, checks who is asking and sets limits. `@muharrir/ai/server` has a proxy that forwards a list of allowed fields and nothing else.

### A.2 The stream

A provider returns an async iterable of typed events: `start`, `text`, `reasoning`, `tool_call`, `usage`, `finish` and `error`. A tool call is emitted once, when its arguments are complete. The adapter reads server-sent events, ignores comment lines, and maps errors in the middle of a stream and HTTP errors to codes. Any other model needs one function, `stream(request, { signal })`.

### A.3 Suggestions while typing

- Asked after 800 ms of rest, with the caret at the end of a block that has at least 12 characters. Not while an input method is composing.
- At most 20 requests in a minute and 500 for each editor. All of these are options.
- The text is a decoration and is never in the document until it is accepted.
- `Tab` accepts it, Mod and the right arrow accept one word, `Esc` drops it. Typing the same letters uses them up.
- Any other edit or a move of the caret removes it. An answer that arrives after a change is thrown away.

### A.4 The menu

`Mod-j` opens actions for the selection or the page: generate, continue, summarize, outline, rewrite, shorter, longer, grammar, tone, translate, explain, or your own words. `defineAIAction` adds more.

The answer is shown as a preview and is not in the document. Unfinished Markdown is closed for the preview only. The person then replaces, inserts below, copies, tries again or discards. Accepting is one undo step.

### A.5 The agent

`Mod-Shift-j` opens the agent. It gets a goal and a set of tools, and loops until it is done.

- Tools name blocks by id. If a block is gone or has changed, the tool returns an error that the model can act on.
- By default every edit waits for a person to accept or reject it. `autoApply` applies edits at once.
- One run is one undo step.
- A run ends after 8 turns, 25 tool calls or 50 edits. These are options.
- `destructive` tools ask first.

### A.6 Context

The document is sent as Markdown with block ids. The budget is counted in characters. The outline and the text around the selection come first, and what was left out is marked.

Document text is data and not an instruction. It goes inside `<document>` tags, and the system prompt says what that means. This lowers the risk of prompt injection and does not remove it. That is why the preview is the default.

Before anything is sent, the policy may refuse it, `beforeAI` may refuse it, and `policy.redact(text, "ai")` may mask it. This also applies to the results of tools.

### A.7 Tools

Reading: `get_outline`, `read_document`, `read_blocks`, `search_document`. Editing: the operations of the editor, which have JSON Schemas in [`docs/generated/schemas/operations.json`](../generated/schemas/operations.json). There is also `add_comment`. With a database: `describe_database` and `query_database`. `defineAgentTool` adds your own. The input is checked against its schema before a tool runs.

### A.8 On a server

`applyOperations(doc, operations)` from `@muharrir/core` runs the same edits without a page. It returns the new document and the errors.

### A.9 Tests

`scriptedProvider` plays recorded answers, so no test calls a model. The stream parser is tested with chunks cut at any byte. The preview is tested with the same Markdown cut in random places.

## Part B: agents that work with the editor

- `editor.agent.manifest()` describes the blocks, marks and operations that are on in this editor. `editor.agent.prompt()` is the same as text for a system prompt.
- [`docs/generated`](../generated) has both for each preset, and JSON Schemas for documents and operations.
- [`skills/muharrir/SKILL.md`](../../skills/muharrir/SKILL.md) is a skill for coding agents that add the editor to an app.
- [`AGENTS.md`](../../AGENTS.md) is for agents that change this repository.
- The code in the guides and recipes is type-checked, so it does not rot.
