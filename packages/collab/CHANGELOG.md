# @muharrir/collab

## 1.1.0

### Added

- `convexSync` takes a `presence` channel and ends it together with the document.
- `authenticationFailed` and `unsyncedChanges` for Yjs providers.

### Changed

- The save status over Yjs says what is saved. A server that refuses makes the editor read-only and keeps what was not sent.

### Fixed

- Over Convex, a snapshot could be stored with text newer than its version, and the next reader got that text twice.

## 1.0.0

Yjs sync with store persistence and presence, and operational transform sync over a Convex-shaped API.
