# @muharrir/expo

Muharrir (محرّر) in an Expo app. The editor runs in a DOM component, and the native side talks to it with JSON and async functions. It is experimental: tested with a simulated bridge, never on a real device.

| Entry | Runs in | What it has |
| --- | --- | --- |
| `@muharrir/expo` | The native side and the web view | Types, `checkDomProps`, `createSnapshotClient`, `createDomHandle`, `uploaderFromActions`, `keyValueFromActions` |
| `@muharrir/expo/dom` | The web view | `DomEditor` |

Three rules of the bridge:

- Props are JSON.
- Functions are async. The known ones are `onChange`, `signUpload`, `searchUsers`, `searchPages`, `getAuthToken` and `onEvent`.
- Methods on the ref return nothing. To read the document, use `createSnapshotClient`.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The whole setup is in [Expo](../../docs/recipes/expo.md).
