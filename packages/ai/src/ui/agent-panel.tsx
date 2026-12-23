import type { JSONObject, MuharrirEditor, Operation } from "@muharrir/core";
import { Button, Content, type OverlayProps, Popover } from "@muharrir/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type AgentEvent,
  type AgentRun,
  type AgentRunOptions,
  type ReviewItem,
  runAgent,
} from "../agent.ts";
import { ensureAIMessages } from "../i18n/index.ts";
import type { AIProvider } from "../protocol.ts";
import type { AgentTool } from "../tools.ts";
import { activityOf } from "./activity.ts";
import { aiErrorText } from "./error-text.ts";
import { useLeave } from "./use-leave.ts";

/** Props of {@link AgentPanel}. */
export interface AgentPanelProps {
  readonly editor: MuharrirEditor;
  readonly provider: AIProvider;
  readonly anchor: OverlayProps["anchor"];
  readonly autoApply?: boolean;
  readonly tools?: readonly AgentTool[];
  readonly beforeAI?: AgentRunOptions["beforeAI"];
  readonly confirm?: AgentRunOptions["confirm"];
  readonly onClose: () => void;
}

// module-state-ok: immutable empty snapshot (stable identity for useSyncExternalStore)
const NO_ITEMS = (): readonly ReviewItem[] => EMPTY_ITEMS;
// module-state-ok: immutable empty list
const EMPTY_ITEMS: readonly ReviewItem[] = [];
// module-state-ok: immutable empty list
const NO_TOOLS: readonly AgentTool[] = [];
const NO_SUBSCRIBE = (): (() => void) => () => undefined;

const preview = (op: Operation): string => {
  const text =
    "markdown" in op && op.markdown ? op.markdown : "text" in op && op.text ? op.text : "";
  const short = text.length > 80 ? `${text.slice(0, 79)}…` : text;
  return short ? `${op.op}: ${short}` : op.op;
};

const MARK = /<!--id:[^>]*-->/g;

/** One proposed change as it would look: the new text, or the old text struck out. */
function Proposal({
  editor,
  op,
}: {
  readonly editor: MuharrirEditor;
  readonly op: Operation;
}): React.JSX.Element {
  if (op.op === "delete_blocks") {
    const gone = editor.agent.serializeBlocks().filter((b) => op.ids.includes(b.id as never)); // as-ok: comparing ids
    if (gone.length > 0)
      return (
        <div className="muharrir-ai-diff" dir="auto">
          <del>{gone.map((b) => b.markdown.replace(MARK, "")).join(" ")}</del>
        </div>
      );
  }
  if ("markdown" in op && op.markdown)
    return (
      <Content
        content={
          { type: "doc", content: [...editor.agent.parseMarkdown(op.markdown)] } as JSONObject
        } // as-ok: parsed blocks
        preset="blocks"
        lang={editor.locale}
      />
    );
  return <span dir="auto">{preview(op)}</span>;
}

/**
 * The agent panel (`Mod-Shift-j`): a goal, what the agent is doing (one line, the steps behind it), and the proposed
 * changes one under the other. Pending
 * blocks are highlighted in the document (`data-flag-ai-pending`), the block being edited carries the agent's cursor
 * (`data-flag-ai-active`). Accepting applies the edits as one undo step.
 */
export function AgentPanel({
  editor,
  provider,
  anchor,
  autoApply = false,
  tools,
  beforeAI,
  confirm,
  onClose,
}: AgentPanelProps): React.JSX.Element {
  const [goal, setGoal] = useState("");
  const [run, setRun] = useState<AgentRun | null>(null);
  const [log, setLog] = useState<readonly AgentEvent[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const activeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const t = editor.t;
  ensureAIMessages(t);
  // The panel can go without being closed (the page changed, the editor went): the agent goes with it.
  useLeave(() => run?.abort());
  const items = useSyncExternalStore(
    run?.review.subscribe ?? NO_SUBSCRIBE,
    run ? run.review.items : NO_ITEMS,
    NO_ITEMS,
  );

  useEffect(() => {
    editor.flags.set(
      "ai-pending",
      items.filter((i) => i.status === "pending").flatMap((i) => [...i.blockIds]),
    );
  }, [editor, items]);
  useEffect(
    () => () => {
      clearTimeout(activeTimer.current);
      editor.flags.clear("ai-pending");
      editor.flags.clear("ai-active");
    },
    [editor],
  );

  const start = (): void => {
    if (goal.trim() === "" || running) return;
    setLog([]);
    setOutcome(null);
    setFailed(null);
    setRunning(true);
    const next = runAgent(editor, {
      goal: goal.trim(),
      provider,
      autoApply,
      ...(tools ? { tools } : {}),
      ...(beforeAI ? { beforeAI } : {}),
      ...(confirm ? { confirm } : {}),
      onEvent: (e) => {
        setLog((l) => [...l, e]);
        if (e.type === "tool_call") {
          const ids =
            (e.args as { id?: unknown; ids?: unknown; position?: Record<string, string> } | null) ??
            {};
          const touched = [
            typeof ids.id === "string" ? ids.id : null,
            ...(Array.isArray(ids.ids) ? ids.ids : []),
            ...Object.values(ids.position ?? {}),
          ].filter((x): x is string => typeof x === "string");
          if (touched.length > 0) {
            editor.flags.set("ai-active", touched);
            clearTimeout(activeTimer.current);
            activeTimer.current = setTimeout(() => editor.flags.clear("ai-active"), 1500);
          }
        }
      },
    });
    setRun(next);
    void next.done.then((r) => {
      setRunning(false);
      if (r.error) {
        setFailed(aiErrorText(editor, r.error));
        return;
      }
      setOutcome(
        r.finish === "done"
          ? t.t("ai.runDone")
          : r.finish === "aborted"
            ? t.t("ai.runStopped")
            : r.finish === "limit"
              ? t.t("ai.runLimit")
              : t.t("ai.runError"),
      );
    });
  };
  const close = (): void => {
    run?.abort();
    onClose();
    editor.focus();
  };
  const pending = items.filter((i) => i.status === "pending");
  const steps = activityOf(editor, tools ?? NO_TOOLS, log);
  const statusText = (i: ReviewItem): string =>
    i.status === "accepted"
      ? t.t("ai.applied")
      : i.status === "rejected"
        ? t.t("ai.rejected")
        : i.status === "failed"
          ? t.t("ai.failed")
          : "";
  return (
    <Popover
      open
      anchor={anchor}
      label={t.t("ai.agent")}
      placement="bottom-end"
      offset={8}
      onDismiss={close}
    >
      <div className="muharrir-agent">
        <div className="muharrir-field">
          <label htmlFor="muharrir-agent-goal">{t.t("ai.goalLabel")}</label>
          <textarea
            id="muharrir-agent-goal"
            className="muharrir-input"
            rows={2}
            value={goal}
            placeholder={t.t("ai.goalPlaceholder")}
            // biome-ignore lint/a11y/noAutofocus: the panel was just opened to type a goal
            autoFocus
            disabled={running}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
            }}
          />
        </div>
        <div className="muharrir-row">
          {running ? <Button onClick={() => run?.abort()}>{t.t("ai.stop")}</Button> : null}
          <Button
            variant="primary"
            disabled={running || goal.trim() === ""}
            aria-disabled={running || goal.trim() === ""}
            onClick={start}
          >
            {t.t("ai.start")}
          </Button>
        </div>
        <div role="status" aria-live="polite" className="muharrir-agent__outcome">
          {running ? (steps.at(-1)?.text ?? t.t("ai.working")) : outcome}
        </div>
        {failed ? (
          <p role="alert" className="muharrir-agent__fail">
            {failed}
          </p>
        ) : null}
        {run && items.length > 0 ? (
          <section aria-label={t.t("ai.review")}>
            <h3 className="muharrir-agent__h">{t.t("ai.review")}</h3>
            <ul className="muharrir-agent__cards">
              {items.map((i) => (
                <li key={i.id} className="muharrir-agent__card" data-status={i.status}>
                  {i.operations.map((op, n) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the operations of a proposal never change
                    <Proposal key={n} editor={editor} op={op} />
                  ))}
                  {i.status === "pending" ? (
                    <span className="muharrir-row">
                      <Button onClick={() => run.review.reject(i.id)}>{t.t("ai.reject")}</Button>
                      <Button variant="primary" onClick={() => run.review.accept(i.id)}>
                        {t.t("ai.accept")}
                      </Button>
                    </span>
                  ) : (
                    <span className="muharrir-agent__state">{statusText(i)}</span>
                  )}
                </li>
              ))}
            </ul>
            {pending.length > 1 ? (
              <div className="muharrir-row">
                <Button onClick={() => run.review.reject("all")}>{t.t("ai.rejectAll")}</Button>
                <Button variant="primary" onClick={() => run.review.accept("all")}>
                  {t.t("ai.acceptAll")}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
        {steps.length > 0 ? (
          <details className="muharrir-agent__activity">
            <summary>{t.t("ai.log")}</summary>
            <ol className="muharrir-agent__log">
              {steps.map((s) => (
                <li key={s.id} dir="auto" data-failed={s.failed ? "" : undefined}>
                  {s.text}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
    </Popover>
  );
}
