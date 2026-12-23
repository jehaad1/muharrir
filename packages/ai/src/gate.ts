import { type MuharrirEditor, MuharrirError } from "@muharrir/core";

/** Host veto before any request leaves the editor (`hooks.beforeAI`, docs/internals/ai.md §A.3). */
export type BeforeAI = (info: {
  readonly feature: "ghost" | "menu" | "agent";
  readonly action?: string;
}) => boolean | Promise<boolean>;

/**
 * Compliance gate shared by every AI entry point: the host policy (`action: "ai"`) and the optional `beforeAI` hook can
 * refuse. Returns the error to surface, or `null` when the request may go on. Never contains document content.
 */
export async function gateAI(
  editor: MuharrirEditor,
  info: { readonly feature: "ghost" | "menu" | "agent"; readonly action?: string },
  beforeAI?: BeforeAI,
): Promise<MuharrirError | null> {
  const decision = editor.policy.check({ action: "ai", detail: info.feature });
  if (decision !== true)
    return new MuharrirError("E_POLICY", decision.deny, { action: "ai", feature: info.feature });
  if (beforeAI && (await beforeAI(info)) === false)
    return new MuharrirError("E_POLICY", "AI is disabled for this content.", {
      action: "ai",
      feature: info.feature,
    });
  return null;
}
