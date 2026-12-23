import { useContext, useEffect } from "react";
import type { CellValue, DateValue, Field, FileRef, SelectOption } from "../model.ts";
import {
  cellText,
  dateText,
  type FormulaErrorValue,
  isEmpty,
  isFormulaError,
  type ValueContext,
} from "../values.ts";
import { DatabaseUIContext, type UserLookup } from "./context.tsx";

/** Only web-safe link schemes are ever made clickable (a `javascript:` URL in a cell is plain text). */
export function safeHref(value: string, kind: "url" | "email" | "phone"): string | null {
  const v = value.trim();
  if (kind === "email") return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v) ? `mailto:${v}` : null;
  if (kind === "phone")
    return /^\+?[\d\s().-]{3,}$/.test(v) ? `tel:${v.replace(/[^\d+]/g, "")}` : null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** A colored chip for a select option (color = palette token, never a literal color). */
export function Chip({
  option,
  label,
}: {
  readonly option?: SelectOption;
  readonly label: string;
}): React.JSX.Element {
  return (
    <span
      className="muharrir-db-chip"
      data-color={option?.color ?? "gray"}
      {...(option ? {} : { "data-removed": "" })}
    >
      {label}
    </span>
  );
}

type FailedKey = `database.cell.failed.${
  | "formula"
  | "field"
  | "type"
  | "zero"
  | "number"
  | "cycle"
  | "limit"}`;

/** What a failed formula says in its cell, by failure code (the code itself is for `values.ts`, not for people). */
const FAILED: Readonly<Record<string, FailedKey>> = {
  "#REF": "database.cell.failed.field",
  "#TYPE": "database.cell.failed.type",
  "#DIV/0": "database.cell.failed.zero",
  "#NUM": "database.cell.failed.number",
  "#CYCLE": "database.cell.failed.cycle",
  "#LIMIT": "database.cell.failed.limit",
};

/** Props of {@link CellView}. */
export interface CellViewProps {
  readonly field: Field;
  readonly value: CellValue | FormulaErrorValue;
  readonly ctx: ValueContext;
  readonly t: (
    key:
      | "database.cell.removedOption"
      | "database.cell.error"
      | FailedKey
      | "database.cell.openLink"
      | "database.cell.rating"
      | "database.cell.files"
      | "database.cell.linkedRow"
      | "database.cell.relation",
    params?: Record<string, string | number>,
  ) => string;
  readonly users?: UserLookup | undefined;
  /** Toggle handler for checkboxes (read-only displays omit it). */
  readonly onToggle?: (() => void) | undefined;
}

/**
 * Read-only rendering of one cell value, by field type. Pure presentation: editing lives in `CellEditor`. Never
 * renders HTML from data (everything is text), links are scheme-checked, a failed formula says why in a few plain words.
 */
export function CellView({
  field,
  value,
  ctx,
  t,
  users,
  onToggle,
}: CellViewProps): React.JSX.Element | null {
  if (isFormulaError(value)) {
    const reason = t(FAILED[value.error] ?? "database.cell.failed.formula");
    return (
      <span
        className="muharrir-db-error"
        data-error={value.error}
        role="img"
        aria-label={t("database.cell.error", { code: reason })}
      >
        {reason}
      </span>
    );
  }
  if (field.type === "checkbox")
    return (
      <button
        type="button"
        role="checkbox"
        tabIndex={-1}
        className="muharrir-db-check"
        aria-checked={value === true}
        aria-label={field.name}
        {...(value === true ? { "data-checked": "" } : {})}
        disabled={!onToggle}
        onClick={(e) => {
          e.stopPropagation();
          onToggle?.();
        }}
      >
        {value === true ? "✓" : ""}
      </button>
    );
  if (isEmpty(value)) return null;
  switch (field.type) {
    case "select": {
      const id = String(value);
      const option = field.options.find((o) => o.id === id);
      return (
        <Chip
          {...(option ? { option } : {})}
          label={option ? option.label : t("database.cell.removedOption", { name: id })}
        />
      );
    }
    case "multiSelect":
      return (
        <span className="muharrir-db-chips">
          {(Array.isArray(value) ? value : []).map((raw) => {
            const id = String(raw);
            const option = field.options.find((o) => o.id === id);
            return (
              <Chip
                key={id}
                {...(option ? { option } : {})}
                label={option ? option.label : t("database.cell.removedOption", { name: id })}
              />
            );
          })}
        </span>
      );
    case "relation":
      return (
        <RelationChips
          target={field.target}
          ids={(Array.isArray(value) ? value : []).map(String)}
          ctx={ctx}
          t={t}
        />
      );
    case "rating": {
      const max = field.max ?? 5;
      const n = typeof value === "number" ? Math.max(0, Math.min(max, Math.round(value))) : 0;
      return (
        <span
          className="muharrir-db-rating"
          role="img"
          aria-label={t("database.cell.rating", { value: n, max })}
        >
          {"★".repeat(n)}
          <span className="muharrir-db-rating__rest">{"★".repeat(max - n)}</span>
        </span>
      );
    }
    case "url":
    case "email":
    case "phone": {
      const text = String(value);
      const href = safeHref(text, field.type);
      return href ? (
        <a
          className="muharrir-db-link"
          href={href}
          {...(field.type === "url" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          title={t("database.cell.openLink")}
          onClick={(e) => e.stopPropagation()}
        >
          {text}
        </a>
      ) : (
        <span>{text}</span>
      );
    }
    case "person":
    case "createdBy":
    case "updatedBy": {
      const id = String(value);
      const who = users?.(id);
      return (
        <span
          className="muharrir-db-person"
          data-initial={(who?.name ?? id).slice(0, 1).toLocaleUpperCase(ctx.locale)}
        >
          {who?.name ?? id}
        </span>
      );
    }
    case "files": {
      const files = (Array.isArray(value) ? value : []) as readonly FileRef[]; // as-ok: files field
      return (
        <span title={t("database.cell.files", { count: files.length })}>
          {files.map((f) => f.name).join(", ")}
        </span>
      );
    }
    case "date":
    case "createdAt":
    case "updatedAt":
      return (
        <span>
          {dateText(
            value as DateValue | string,
            ctx.locale,
            field.type === "date" ? field.includeTime === true : true,
          )}
        </span>
      ); // as-ok: date field values
    default:
      return <span>{cellText(field, value, ctx)}</span>;
  }
}

/**
 * Linked rows as chips with their titles (never ids). Titles are fetched lazily through the database UI's cache when
 * there is one; outside a provider (static renders) the context's `titleOf` answers.
 */
function RelationChips({
  target,
  ids,
  ctx,
  t,
}: {
  readonly target: string;
  readonly ids: readonly string[];
  readonly ctx: ValueContext;
  readonly t: CellViewProps["t"];
}): React.JSX.Element {
  const ui = useContext(DatabaseUIContext);
  const request = ui?.titles.request;
  const key = ids.join("\u0000");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `ids` by value
  useEffect(() => {
    request?.(target, ids);
  }, [request, target, key]);
  return (
    <span
      className="muharrir-db-chips"
      role="group"
      aria-label={t("database.cell.relation", { count: ids.length })}
    >
      {ids.map((id) => {
        const title = ctx.titleOf?.(target, id);
        return (
          <span key={id} className="muharrir-db-chip muharrir-db-chip--row" data-color="gray">
            {title ?? t("database.cell.linkedRow")}
          </span>
        );
      })}
    </span>
  );
}
