/** Actions a policy can veto (`docs/internals/reliability.md §4`). */
export type PolicyAction = "copy" | "cut" | "paste" | "export" | "drop" | "upload" | "embed" | "ai";

/** Allow, or deny with a human-readable reason (shown to the user, logged without content). */
export type PolicyDecision = true | { readonly deny: string };

/** Context of an action; never contains document content by default. */
export interface PolicyContext {
  readonly action: PolicyAction;
  /** Format for exports, MIME for uploads, URL for embeds, … */
  readonly detail?: string;
  readonly size?: number;
  /** Exports: how many places `redact` masked (never what they said). */
  readonly redacted?: number;
}

/** Why content is being redacted. */
export type RedactPurpose = "ai" | "export" | "log";

/** Compliance hooks. Every method is optional; absent means allowed. */
export interface Policy {
  decide?(ctx: PolicyContext): PolicyDecision;
  /** Transform text before it leaves the editor (AI prompts, exports, logs). */
  redact?(text: string, purpose: RedactPurpose): string;
  /** Typed, content-free audit stream for the host's logging. */
  audit?(event: PolicyAuditEvent): void;
}

/** One audit record. */
export interface PolicyAuditEvent {
  readonly at: number;
  readonly action: PolicyAction;
  readonly allowed: boolean;
  readonly reason?: string;
  readonly detail?: string;
  /** Exports: how many places `redact` masked. */
  readonly redacted?: number;
}

/**
 * Compose policies: all must allow (first denial wins); redactions apply in order; audits fan out.
 * @example
 * ```tsx
 * import { composePolicies, createRedactor } from "@muharrir/core";
 *
 * export const policy = composePolicies(createRedactor(), {
 *   decide: (ctx) => (ctx.action === "export" ? { deny: "Exports are off" } : true),
 * });
 * ```
 */
export function composePolicies(...policies: readonly Policy[]): Policy {
  return {
    decide(ctx) {
      for (const p of policies) {
        const d = p.decide?.(ctx);
        if (d !== undefined && d !== true) return d;
      }
      return true;
    },
    redact: (text, purpose) => policies.reduce((t, p) => p.redact?.(t, purpose) ?? t, text),
    audit(event) {
      for (const p of policies) p.audit?.(event);
    },
  };
}

/** Evaluates a policy and records the outcome. */
export interface PolicyGuard {
  check(ctx: PolicyContext): PolicyDecision;
  redact(text: string, purpose: RedactPurpose): string;
}

/** Create the guard used by the editor; `onDenied` raises `policy:denied`. */
export function createPolicyGuard(
  policy: Policy | undefined,
  options: { now?: () => number; onDenied?: (ctx: PolicyContext, reason: string) => void } = {},
): PolicyGuard {
  const now = options.now ?? (() => Date.now());
  return {
    check(ctx) {
      const decision = policy?.decide?.(ctx) ?? true;
      const allowed = decision === true;
      policy?.audit?.({
        at: now(),
        action: ctx.action,
        allowed,
        ...(allowed ? {} : { reason: decision.deny }),
        ...(ctx.detail ? { detail: ctx.detail } : {}),
        ...(ctx.redacted ? { redacted: ctx.redacted } : {}),
      });
      if (!allowed) options.onDenied?.(ctx, decision.deny);
      return decision;
    },
    redact: (text, purpose) => policy?.redact?.(text, purpose) ?? text,
  };
}
