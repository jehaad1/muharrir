import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formulaFunctionList } from "../formula/index.ts";
import type { Field } from "../model.ts";
import { ChoiceField } from "./choice.tsx";
import { useDatabaseUI } from "./context.tsx";

/** Formula text, live validation, a searchable function / field list that inserts at the cursor, and the result type. */
export function FormulaEditor({
  draft,
  onChange,
  error,
}: {
  draft: Extract<Field, { type: "formula" }>;
  onChange: (f: Field) => void;
  error: string | null;
}): React.JSX.Element {
  const { t, fields } = useDatabaseUI();
  const area = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  // React has committed the controlled textarea value before layout effects run.
  // Return focus now so the next space types text instead of activating the field button again.
  useLayoutEffect(() => {
    const el = area.current;
    const caret = pendingCaret.current;
    if (!el || caret === null) return;
    pendingCaret.current = null;
    el.focus();
    el.setSelectionRange(caret, caret);
  });
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = useMemo(
    () =>
      formulaFunctionList().filter(
        (f) => q === "" || f.name.toLowerCase().includes(q) || f.doc.toLowerCase().includes(q),
      ),
    [q],
  );
  const insert = (text: string): void => {
    const el = area.current;
    const at = el
      ? [el.selectionStart, el.selectionEnd]
      : [draft.expression.length, draft.expression.length];
    const next = `${draft.expression.slice(0, at[0])}${text}${draft.expression.slice(at[1])}`;
    const pos = (at[0] ?? 0) + text.length;
    pendingCaret.current = text.endsWith("()") ? pos - 1 : pos;
    onChange({ ...draft, expression: next });
  };
  return (
    <>
      <label className="muharrir-db-field">
        <span>{t("database.field.expression")}</span>
        <textarea
          ref={area}
          className="muharrir-db-input muharrir-db-formula"
          dir="ltr"
          spellCheck={false}
          rows={3}
          value={draft.expression}
          aria-invalid={error !== null}
          onChange={(e) => onChange({ ...draft, expression: e.target.value })}
        />
      </label>
      <p className="muharrir-db-muted" role={error ? "alert" : undefined}>
        {error ?? t("database.field.valid")}
      </p>
      <ChoiceField
        label={t("database.field.resultType")}
        value={draft.resultType}
        options={(["number", "text", "boolean", "date"] as const).map((r) => ({
          id: r,
          label: t(`database.field.result.${r}` as "database.field.result.text"),
        }))}
        onChange={(resultType) => onChange({ ...draft, resultType })}
      />
      <fieldset className="muharrir-db-field">
        <legend>{t("database.formula.fields")}</legend>
        <div className="muharrir-db-chips-edit">
          {fields
            .filter((f) => f.id !== draft.id)
            .map((f) => (
              <button
                key={f.id}
                type="button"
                className="muharrir-btn"
                onClick={() => insert(`prop(${JSON.stringify(f.name)})`)}
              >
                {f.name}
              </button>
            ))}
        </div>
      </fieldset>
      <div className="muharrir-db-field">
        <input
          className="muharrir-db-input"
          type="search"
          aria-label={t("database.formula.search")}
          placeholder={t("database.formula.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul
          className="muharrir-db-fieldlist muharrir-db-functions"
          aria-label={t("database.field.functions")}
        >
          {list.length === 0 ? (
            <li className="muharrir-db-muted">{t("database.formula.noMatch")}</li>
          ) : null}
          {list.map((f) => (
            <li key={f.name}>
              <button
                type="button"
                className="muharrir-db-fn"
                onClick={() => insert(`${f.name}()`)}
                title={f.doc}
              >
                <code dir="ltr">{f.sig}</code>
                <span className="muharrir-db-muted">{f.doc}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
