import type { SearchQuery } from "@muharrir/core";
import { useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { Icon } from "../ui/icons.tsx";
import { IconButton } from "../ui/primitives.tsx";

// module-state-ok: immutable timing constant (docs/internals/behaviors.md §9)
const FIND_DEBOUNCE_MS = 120;
// module-state-ok: immutable limit (docs/internals/edge-cases.md EC-FND-27): longer selections search "in selection" instead
const PREFILL_MAX = 200;

/**
 * Find & replace bar (`Mod-f`). The matching engine lives in `editor.search`; this renders its state:
 * debounced query, count (live region), next/previous, replace one/all, options. `Esc` closes and returns to the text.
 */
export function FindBar(): React.JSX.Element | null {
  const { editor, findOpen, closeFind, announce } = useEditorContext();
  const t = editor.t;
  const input = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [invalid, setInvalid] = useState(false);
  // "In selection": captured when the bar opens on a multi-line or very long selection, then followed by the session
  // (a range scope maps through edits); changing the selection afterward never widens or moves it (EC-FND-20/27).
  const [scope, setScope] = useState<{ from: number; to: number } | null>(null);
  const state = useEditorState(editor, (e) => ({
    total: e.search.results().total,
    current: e.search.current,
    active: e.search.query !== null,
    islands: e.search.islandResults().total,
  }));
  const [islandCursor, setIslandCursor] = useState(0);

  // Open: focus the field, prefilled with a short single-line selection; any other selection becomes the scope.
  useEffect(() => {
    if (!findOpen) return;
    const sel = editor.selection.get();
    const short = !sel.text.includes("\n") && sel.text.length < PREFILL_MAX;
    if (!sel.empty && short) setTerm(sel.text);
    setScope(!sel.empty && !short ? { from: sel.from, to: sel.to } : null);
    queueMicrotask(() => {
      input.current?.focus();
      input.current?.select();
    });
  }, [findOpen, editor]);

  // Debounced query (an empty term clears the highlights).
  useEffect(() => {
    if (!findOpen) return;
    const timer = setTimeout(() => {
      if (term === "") {
        editor.search.clear();
        setInvalid(false);
        return;
      }
      const query: SearchQuery = {
        term,
        caseSensitive,
        mode: regex ? "regex" : wholeWord ? "wholeWord" : "literal",
        ...(scope ? { scope: { range: scope } } : {}),
      };
      try {
        setInvalid(editor.search.setQuery(query).error !== undefined);
      } catch {
        setInvalid(true);
      }
    }, FIND_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [findOpen, term, caseSensitive, wholeWord, regex, scope, editor]);

  // Announce the count for assistive technology.
  useEffect(() => {
    if (findOpen && term !== "" && !invalid)
      announce(t.t("search.matches", { count: state.total }));
  }, [findOpen, term, invalid, state.total, announce, t]);

  if (!findOpen) return null;
  const replace = (all: boolean): void => {
    editor.search.setReplacement({
      text: replacement,
      mode: "literal",
      preserveCase: false,
      inheritMarks: "first",
    });
    const report = all
      ? editor.search.replaceAll({ islands: true })
      : editor.search.replaceCurrent();
    announce(t.t("find.replaced", { count: report.replaced }));
  };
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeFind();
      editor.focus();
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (e.currentTarget === e.target || (e.target as HTMLElement).dataset["find"] === "term") {
        if (e.shiftKey) editor.search.prev();
        else editor.search.next();
      } else replace(false);
    }
  };
  const count =
    state.total === 0 || state.current < 0
      ? t.t("search.matches", { count: state.total })
      : t.t("find.position", {
          current: t.number(state.current + 1),
          total: t.number(state.total),
        });
  const editable = editor.isEditable;
  const nextInIsland = (): void => {
    const n = islandCursor % Math.max(1, state.islands);
    if (editor.search.goToIslandHit(n)) setIslandCursor(n + 1);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: ARIA search landmark on a container with several controls
    <div
      className="muharrir-find"
      role="search"
      aria-label={t.t("search.find")}
      onKeyDown={onKeyDown}
    >
      <div className="muharrir-find-row">
        <input
          ref={input}
          data-find="term"
          className="muharrir-input"
          type="search"
          autoComplete="off"
          spellCheck={false}
          aria-label={t.t("search.find")}
          aria-invalid={invalid}
          placeholder={t.t("search.find")}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <span className="muharrir-find-count" aria-hidden="true">
          {invalid ? t.t("find.invalidRegex") : count}
        </span>
        <IconButton
          icon="arrow-up"
          label={t.t("find.prev")}
          onClick={() => editor.search.prev()}
          disabled={state.total === 0}
        />
        <IconButton
          icon="arrow-down"
          label={t.t("find.next")}
          onClick={() => editor.search.next()}
          disabled={state.total === 0}
        />
        <span className="muharrir-find-options">
          <button
            type="button"
            className="muharrir-btn muharrir-find-option"
            data-variant="ghost"
            aria-pressed={caseSensitive}
            title={t.t("find.caseSensitive")}
            aria-label={t.t("find.caseSensitive")}
            onClick={() => setCaseSensitive((v) => !v)}
          >
            {/* Code-like labels keep their own order in a right-to-left bar (".*" never reads "*."). */}
            <bdi dir="ltr">Aa</bdi>
          </button>
          <button
            type="button"
            className="muharrir-btn muharrir-find-option"
            data-variant="ghost"
            aria-pressed={wholeWord}
            title={t.t("find.wholeWord")}
            aria-label={t.t("find.wholeWord")}
            onClick={() => setWholeWord((v) => !v)}
          >
            <bdi dir="ltr">ab</bdi>
          </button>
          <button
            type="button"
            className="muharrir-btn muharrir-find-option"
            data-variant="ghost"
            aria-pressed={regex}
            title={t.t("find.regex")}
            aria-label={t.t("find.regex")}
            onClick={() => setRegex((v) => !v)}
          >
            <bdi dir="ltr">.*</bdi>
          </button>
          {scope ? (
            <button
              type="button"
              className="muharrir-btn muharrir-find-option"
              data-variant="ghost"
              aria-pressed={true}
              title={t.t("find.inSelection")}
              aria-label={t.t("find.inSelection")}
              onClick={() => setScope(null)}
            >
              <Icon name="check" />
            </button>
          ) : null}
        </span>
        <IconButton
          icon="x"
          className="muharrir-find-close"
          label={t.t("find.close")}
          onClick={() => {
            closeFind();
            editor.focus();
          }}
        />
      </div>
      {state.islands > 0 && !invalid ? (
        <div className="muharrir-find-row muharrir-find-islands">
          <span className="muharrir-find-count">
            {t.t("find.islands", { count: state.islands })}
          </span>
          <button
            type="button"
            className="muharrir-btn"
            data-variant="outline"
            onClick={nextInIsland}
          >
            {t.t("find.islandsNext")}
          </button>
        </div>
      ) : null}
      {editable ? (
        <div className="muharrir-find-row muharrir-find-replace">
          <input
            data-find="replace"
            className="muharrir-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label={t.t("find.replaceWith")}
            placeholder={t.t("find.replaceWith")}
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
          />
          <button
            type="button"
            className="muharrir-btn"
            data-variant="outline"
            disabled={state.total === 0}
            onClick={() => replace(false)}
          >
            {t.t("search.replace")}
          </button>
          <button
            type="button"
            className="muharrir-btn"
            data-variant="outline"
            disabled={state.total + state.islands === 0}
            onClick={() => replace(true)}
          >
            {t.t("search.replaceAll")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
