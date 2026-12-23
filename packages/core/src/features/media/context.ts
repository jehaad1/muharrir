import { type EditorState, NodeSelection } from "../../kernel/index.ts";
import type { MediaKind } from "./attrs.ts";

// module-state-ok: immutable lookup
const KINDS: ReadonlySet<string> = new Set(["image", "video", "audio", "file"]);

/** What media UI needs to know about the selection (flat primitives: cheap to compare). */
export interface MediaContext {
  /** Document position of the media node. */
  readonly pos: number;
  readonly kind: MediaKind;
  readonly src: string | null;
  readonly uploadId: string | null;
  readonly align: string | null;
  readonly width: number | null;
  readonly alt: string | null;
  /** The image feature demands alternative text (`requireAlt`). */
  readonly requireAlt: boolean;
  /** File name (file blocks). */
  readonly name: string | null;
  /** The node itself is selected (not just a caret in its caption). */
  readonly nodeSelected: boolean;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The media block holding the selection (node-selected or caret in its caption), or `null`. */
export function mediaContext(state: EditorState): MediaContext | null {
  const { selection } = state;
  let pos = -1;
  let nodeSelected = false;
  if (selection instanceof NodeSelection && KINDS.has(selection.node.type.name)) {
    pos = selection.from;
    nodeSelected = true;
  } else {
    const { $from } = selection;
    for (let d = $from.depth; d > 0; d--)
      if (KINDS.has($from.node(d).type.name)) {
        pos = $from.before(d);
        break;
      }
  }
  const node = pos >= 0 ? state.doc.nodeAt(pos) : null;
  if (!node) return null;
  const a = node.attrs;
  return {
    pos,
    kind: node.type.name as MediaKind, // as-ok: checked against KINDS
    src: str(a["src"]),
    uploadId: str(a["uploadId"]),
    align: str(a["align"]),
    width: typeof a["width"] === "number" ? a["width"] : null,
    alt: str(a["alt"]),
    requireAlt: node.type.spec["muharrirRequireAlt"] === true,
    name: str(a["name"]),
    nodeSelected,
  };
}
