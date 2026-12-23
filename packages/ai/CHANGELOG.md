# @muharrir/ai

## 1.1.0

### Added

- `label` on a tool says what it does in the activity line.

### Changed

- The AI panels are one surface, with one row of actions.
- A rewrite is compared as text: old words struck, new words underlined and colored.
- Stop works at once, also when the model does not listen. After "too many requests" the Retry button counts down.
- An answer that was cut off is an error and cannot replace your text. Its words can still be copied or put below.

### Fixed

- Writing around the selection while a request runs no longer refuses the answer.
- The page title and the outline tool go through the host's redaction.
- An OpenRouter key found in the browser is always refused.
- A suggestion that was accepted and undone is not offered again until you type.

## 1.0.0

`openRouter()` through your own proxy, the proxy handler, streaming preview, ghost text, preset and free actions, and an agent with validated tools.
