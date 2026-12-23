import type { JSONObject, MuharrirEditor, TextOp } from "@muharrir/core";
import { Button, Content, IconButton, Menu, type OverlayProps, Popover } from "@muharrir/react";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ensureAIMessages } from "../i18n/index.ts";
import type { AISession, AISessionState } from "../session.ts";
import { aiErrorText, secondsText } from "./error-text.ts";
import { readableDiff } from "./readable-diff.ts";

/**
 * Diff runs with a stable key (their offset in the result), not their list index. `apart`: the old words and the new
 * ones that take their place touch each other, and would read as one word.
 */
function diffRuns(ops: readonly TextOp[]): { key: string; op: TextOp; apart: boolean }[] {
  let at = 0;
  return ops.map((op, i) => {
    const key = `${op.op}@${at}`;
    at += op.text.length;
    const before = ops[i - 1];
    const swap = before !== undefined && before.op !== "equal" && op.op !== "equal";
    return { key, op, apart: swap && !/\s$/.test(before.text) && !/^\s/.test(op.text) };
  });
}

/** What is left of the time the server asked to wait, counted down once a second (0 = go ahead). */
function useWait(error: AISessionState["error"]): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const until = Date.now() + (error?.retryAfterMs ?? 0);
    const tick = (): void => setLeft(Math.max(0, until - Date.now()));
    tick();
    if (!error?.retryAfterMs) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [error]);
  return left;
}

/** Props of {@link AIResultPanel}. */
export interface AIResultPanelProps {
  readonly editor: MuharrirEditor;
  readonly session: AISession;
  readonly anchor: OverlayProps["anchor"];
  readonly onClose: () => void;
}

/**
 * The preview-then-commit panel: streams the answer as rendered blocks (or a word diff for rewrites). One row of
 * actions: what to do with the answer, discard it, try again, and the rest behind "more". Nothing is written to the
 * document until the user chooses.
 */
export function AIResultPanel({
  editor,
  session,
  anchor,
  onClose,
}: AIResultPanelProps): React.JSX.Element {
  const state = useSyncExternalStore(
    session.state.subscribe,
    session.state.getSnapshot,
    session.state.getSnapshot,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  ensureAIMessages(editor.t);
  const t = editor.t;
  const streaming = state.status === "streaming";
  const wait = useWait(state.error);
  // Refused by the host's own rules: asking again gets the same answer.
  const canRetry = state.status === "error" && state.error?.code !== "E_POLICY";
  /** What came before it failed is not thrown away: it can be copied, or put next to the text. */
  const partial = state.status === "error" && state.text.trim() !== "";
  const canCommit = state.status === "done" || state.status === "aborted";
  const replace = state.action.output === "replace" && state.diff !== null;
  const commit = (mode: "replace" | "insert"): void => {
    const result = session.commit(mode);
    if (result.ok) {
      onClose();
      editor.focus();
    } else setProblem(aiErrorText(editor, { code: result.error.code }));
  };
  const closeMenu = (): void => {
    setMenu(false);
    more.current?.focus();
  };
  const copy = (): void => {
    void navigator.clipboard?.writeText(state.text).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  const again = (): void => {
    if (wait > 0) return;
    setProblem(null);
    setCopied(false);
    session.regenerate();
  };
  const close = (): void => {
    session.discard();
    onClose();
    editor.focus();
  };
  const failed = state.status === "error";
  const main = failed ? null : state.action.output === "panel" ? null : state.action.output;
  const rest = [
    ...((canCommit && main === "replace") || (partial && state.action.output !== "panel")
      ? [{ id: "insert", label: t.t("ai.insertBelow") }]
      : []),
    ...((canCommit && state.text) || partial ? [{ id: "copy", label: t.t("ai.copy") }] : []),
  ];
  return (
    <Popover
      open
      anchor={anchor}
      label={
        t.t(`ai.action.${state.action.id}` as never) === `ai.action.${state.action.id}`
          ? state.action.label
          : t.t(`ai.action.${state.action.id}` as never)
      }
      placement="bottom-start"
      offset={8}
      // While its menu is open, Esc or a press elsewhere is for the menu.
      onDismiss={() => {
        if (!menu) close();
      }}
    >
      <div className="muharrir-ai-result" data-status={state.status}>
        <div className="muharrir-ai-result__status" role="status" aria-live="polite">
          {streaming ? t.t("ai.working") : copied ? t.t("ai.copied") : ""}
        </div>
        {state.error ? (
          <p role="alert" className="muharrir-ai-result__error">
            {aiErrorText(editor, { code: state.error.code })}
          </p>
        ) : null}
        {problem ? (
          <p role="alert" className="muharrir-ai-result__error">
            {problem}
          </p>
        ) : null}
        <div className="muharrir-ai-result__body" dir="auto">
          {replace && state.status !== "streaming" ? (
            <p className="muharrir-ai-diff">
              {diffRuns(readableDiff(state.diff ?? [])).map(({ key, op, apart }) => (
                <Fragment key={key}>
                  {apart ? " " : null}
                  {op.op === "equal" ? (
                    op.text
                  ) : op.op === "insert" ? (
                    <ins>{op.text}</ins>
                  ) : (
                    <del>{op.text}</del>
                  )}
                </Fragment>
              ))}
            </p>
          ) : state.preview.blocks.length > 0 ? (
            <Content
              content={{ type: "doc", content: [...state.preview.blocks] } as JSONObject}
              preset="blocks"
              lang={editor.locale}
            />
          ) : null}
        </div>
        <div className="muharrir-ai-result__actions">
          {canCommit ? (
            <IconButton icon="refresh" label={t.t("ai.regenerate")} onClick={again} />
          ) : null}
          {rest.length > 0 ? (
            <IconButton
              ref={more}
              icon="more"
              label={t.t("ai.more")}
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            />
          ) : null}
          <span className="muharrir-ai-result__gap" />
          <Button onClick={close}>{t.t("ai.discard")}</Button>
          {streaming ? <Button onClick={() => session.abort()}>{t.t("ai.stop")}</Button> : null}
          {canRetry ? (
            <Button aria-disabled={wait > 0} onClick={again}>
              {t.t("ai.retry")}
              {wait > 0 ? <bdi> {secondsText(editor, wait)}</bdi> : null}
            </Button>
          ) : null}
          {canCommit && main ? (
            <Button variant="primary" onClick={() => commit(main)}>
              {main === "replace" ? t.t("ai.replace") : t.t("ai.insertBelow")}
            </Button>
          ) : null}
        </div>
      </div>
      <Menu
        open={menu}
        anchor={more.current}
        label={t.t("ai.more")}
        itemRole="menuitem"
        placement="top-start"
        offset={4}
        items={rest}
        onDismiss={closeMenu}
        onSelect={(id) => {
          closeMenu();
          if (id === "copy") copy();
          else commit("insert");
        }}
      />
    </Popover>
  );
}
