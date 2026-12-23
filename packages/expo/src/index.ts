/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export {
  ACTION_PROPS,
  checkDomProps,
  type PropProblem,
  type PropProblemKind,
} from "./check-props.ts";
export { createDomHandle, isRunnableCommand } from "./handle.ts";
export {
  keyValueFromActions,
  mentionDirectoryFromAction,
  type NativeKeyValueActions,
  uploaderFromActions,
} from "./native-actions.ts";
export type {
  DomBlockInput,
  DomChangeMeta,
  DomEditorHandle,
  DomEditorProps,
  DomEvent,
  DomMentionRef,
  DomSafeArea,
} from "./props.ts";
export {
  createSnapshotClient,
  type SnapshotClient,
  type SnapshotClientOptions,
} from "./snapshot-client.ts";
