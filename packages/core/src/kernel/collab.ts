/**
 * Operational-transform client primitives (`prosemirror-collab`), re-exported through the kernel seam so adapter code
 * never imports the engine directly.
 */
export { collab, getVersion, receiveTransaction, sendableSteps } from "prosemirror-collab";
