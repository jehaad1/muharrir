import type { MuharrirEditor } from "@muharrir/core";

/** Seconds in the reader's language, in Western digits: `12s`, `12 ث`. */
export const secondsText = (editor: MuharrirEditor, ms: number): string =>
  new Intl.NumberFormat(`${editor.locale}-u-nu-latn`, {
    style: "unit",
    unit: "second",
    unitDisplay: "narrow",
  }).format(Math.ceil(ms / 1000));

/** A user-facing, localized message for an AI error code (the raw message stays in logs, never in the UI). */
export function aiErrorText(
  editor: MuharrirEditor,
  error: { readonly code: string; readonly retryAfterMs?: number },
): string {
  const t = editor.t;
  switch (error.code) {
    case "E_AI_RATE_LIMITED": {
      const base = t.t("ai.errorRateLimited");
      return error.retryAfterMs ? `${base} (${secondsText(editor, error.retryAfterMs)})` : base;
    }
    case "E_AI_QUOTA":
      return t.t("ai.errorQuota");
    case "E_AI_UNAUTHORIZED":
      return t.t("ai.errorUnauthorized");
    case "E_POLICY":
      return t.t("ai.errorPolicy");
    case "E_CONFLICT":
      return t.t("ai.errorConflict");
    case "E_AI_BAD_OUTPUT":
      return t.t("ai.errorCut");
    default:
      return t.t("ai.error");
  }
}
