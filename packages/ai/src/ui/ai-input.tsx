import type { MuharrirEditor } from "@muharrir/core";
import { Button, type OverlayProps, Popover } from "@muharrir/react";
import { type FormEvent, useState } from "react";
import type { AIAction } from "../actions.ts";

/** Props of {@link AIInput}. */
export interface AIInputProps {
  readonly editor: MuharrirEditor;
  readonly action: AIAction;
  readonly anchor: OverlayProps["anchor"];
  readonly onRun: (input: { params: Record<string, string>; prompt: string }) => void;
  readonly onCancel: () => void;
}

/** Collects what an action still needs before it runs: a tone or language, and/or the user's own words. */
export function AIInput({
  editor,
  action,
  anchor,
  onRun,
  onCancel,
}: AIInputProps): React.JSX.Element {
  const [params, setParams] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (action.params ?? []).map((p) => [p.name, p.default ?? p.options?.[0] ?? ""]),
    ),
  );
  const [prompt, setPrompt] = useState("");
  const t = editor.t;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (action.freePrompt && prompt.trim() === "") return;
    onRun({ params, prompt: prompt.trim() });
  };
  const label = (p: { name: string; label: string }): string =>
    p.name === "tone"
      ? t.t("ai.paramTone")
      : p.name === "language"
        ? t.t("ai.paramLanguage")
        : p.label;
  return (
    <Popover
      open
      anchor={anchor}
      label={t.t("ai.menu")}
      placement="bottom-start"
      offset={8}
      onDismiss={onCancel}
    >
      <form className="muharrir-ai-input" onSubmit={submit}>
        {(action.params ?? []).map((p) => (
          <div className="muharrir-field" key={p.name}>
            <label htmlFor={`muharrir-ai-${p.name}`}>{label(p)}</label>
            {p.free ? (
              <input
                id={`muharrir-ai-${p.name}`}
                className="muharrir-input"
                list={`muharrir-ai-${p.name}-list`}
                value={params[p.name] ?? ""}
                onChange={(e) => setParams({ ...params, [p.name]: e.target.value })}
              />
            ) : (
              <select
                id={`muharrir-ai-${p.name}`}
                className="muharrir-input"
                value={params[p.name] ?? ""}
                onChange={(e) => setParams({ ...params, [p.name]: e.target.value })}
              >
                {(p.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )}
            {p.free && p.options ? (
              <datalist id={`muharrir-ai-${p.name}-list`}>
                {p.options.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            ) : null}
          </div>
        ))}
        {action.freePrompt ? (
          <div className="muharrir-field">
            <label htmlFor="muharrir-ai-prompt">{t.t("ai.promptLabel")}</label>
            <textarea
              id="muharrir-ai-prompt"
              className="muharrir-input"
              rows={3}
              placeholder={t.t("ai.promptPlaceholder")}
              value={prompt}
              // biome-ignore lint/a11y/noAutofocus: the user just chose an action that needs their words
              autoFocus
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
              }}
            />
          </div>
        ) : null}
        <div className="muharrir-row">
          <Button onClick={onCancel}>{t.t("comment.cancel")}</Button>
          <Button type="submit" variant="primary">
            {t.t("ai.run")}
          </Button>
        </div>
      </form>
    </Popover>
  );
}
