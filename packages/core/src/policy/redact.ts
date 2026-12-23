import type { Policy } from "./policy.ts";

/** A named pattern to redact. */
export interface RedactionRule {
  readonly name: string;
  readonly pattern: RegExp;
  /** Extra validation (e.g. Luhn) to cut false positives. */
  readonly validate?: (match: string) => boolean;
}

function luhn(digits: string): boolean {
  const d = digits.replace(/\D/g, "");
  if (d.length < 12 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** Built-in PII rules: e-mail, payment card (Luhn-checked), phone numbers, IBAN. */
export const PII_RULES: readonly RedactionRule[] = [
  { name: "email", pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { name: "card", pattern: /\b(?:\d[ -]?){12,19}\b/g, validate: luhn },
  { name: "iban", pattern: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g },
  {
    name: "phone",
    pattern: /(?<![\w])\+?\d[\d\s().-]{7,}\d(?![\w])/g,
    validate: (m) => {
      const n = m.replace(/\D/g, "").length;
      return n >= 9 && n <= 15;
    },
  },
];

/**
 * Create a redacting policy (`[redacted:email]` placeholders).
 * @example
 * ```tsx
 * import { createEditor, createRedactor } from "@muharrir/core";
 *
 * // Emails and phone numbers never reach the AI.
 * createEditor({ preset: "blocks", policy: createRedactor() });
 * ```
 */
export function createRedactor(
  rules: readonly RedactionRule[] = PII_RULES,
  purposes: readonly ("ai" | "export" | "log")[] = ["ai", "log"],
): Policy {
  return {
    redact(text, purpose) {
      if (!purposes.includes(purpose)) return text;
      let out = text;
      for (const rule of rules) {
        out = out.replace(rule.pattern, (m) =>
          rule.validate && !rule.validate(m) ? m : `[redacted:${rule.name}]`,
        );
      }
      return out;
    },
  };
}
