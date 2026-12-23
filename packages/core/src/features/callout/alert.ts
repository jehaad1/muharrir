import type { MarkdownParseHelpers, MarkdownToken } from "../../kernel/index.ts";
import type { CalloutVariant } from "./index.ts";

/** GFM alert type → callout variant. */
export const VARIANT_OF_ALERT: Readonly<Record<string, CalloutVariant>> = {
  NOTE: "info",
  TIP: "tip",
  IMPORTANT: "warning",
  WARNING: "warning",
  CAUTION: "danger",
};
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

/**
 * GFM alert (`> [!NOTE]`) → callout, or `null` when the blockquote token is an ordinary quote.
 * Called by the blockquote feature (a second handler on the `blockquote` token would hide its renderer).
 */
export function parseCalloutAlert(
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): ReturnType<MarkdownParseHelpers["createNode"]> | null {
  const first = token.tokens?.[0] as MarkdownToken | undefined;
  const match = first?.type === "paragraph" ? ALERT.exec(first.text ?? "") : null;
  if (!first || !match) return null;
  const variant = VARIANT_OF_ALERT[(match[1] ?? "NOTE").toUpperCase()] ?? "info";
  const rest = (first.text ?? "").slice(match[0].length);
  const children = [
    ...(rest.trim() === ""
      ? []
      : [
          helpers.createNode(
            "paragraph",
            undefined,
            helpers.parseInline(helpers.tokenizeInline?.(rest) ?? []),
          ),
        ]),
    ...helpers.parseChildren(token.tokens?.slice(1) ?? []),
  ];
  return helpers.createNode(
    "callout",
    { variant },
    children.length > 0 ? children : [helpers.createNode("paragraph")],
  );
}
