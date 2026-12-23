# @muharrir/expo

## 1.1.0

### Changed

- The editor follows its `mode` prop.
- Wrong arguments to the native handle come back as `error` events.
- A snapshot asked for before the editor is ready fails at once.

### Fixed

- A native render that sends the same values again no longer warns that the content changed.

## 1.0.0

Experimental. The `'use dom'` bridge for Expo: JSON props, native actions and an imperative handle.
