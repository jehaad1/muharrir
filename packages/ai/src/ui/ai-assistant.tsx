import {
  createPositionService,
  IconButton,
  Menu,
  type MenuEntry,
  type OverlayProps,
  useEditorContext,
} from "@muharrir/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { AIAction } from "../actions.ts";
import type { BeforeAI } from "../gate.ts";
import {
  createGhostController,
  type GhostController,
  type GhostOptions,
} from "../ghost-controller.ts";
import { ensureAIMessages } from "../i18n/index.ts";
import type { AIProvider } from "../protocol.ts";
import { type AISession, createAIController } from "../session.ts";
import type { AgentTool } from "../tools.ts";
import { AgentPanel } from "./agent-panel.tsx";
import { AIAssistantContext, type AIAssistantControls, useAI } from "./ai-context.tsx";
import { AIInput } from "./ai-input.tsx";
import { AIResultPanel } from "./ai-result.tsx";
import { useLeave } from "./use-leave.ts";

type Anchor = NonNullable<OverlayProps["anchor"]>;
type UI =
  | { kind: "closed" }
  | { kind: "menu"; anchor: Anchor }
  | { kind: "input"; action: AIAction; anchor: Anchor }
  | { kind: "result"; session: AISession; anchor: Anchor }
  | { kind: "agent"; anchor: Anchor };

/** Props of {@link AIAssistant}. */
export interface AIAssistantProps {
  readonly provider: AIProvider;
  /** Ghost text: `false` turns it off; options tune idle time, caps, … (default on when the editor has the feature). */
  readonly ghost?: boolean | Omit<GhostOptions, "provider" | "beforeAI">;
  readonly actions?: readonly AIAction[];
  /** The agent panel (`Mod-Shift-j`); `false` hides it. */
  readonly agent?:
    | boolean
    | {
        readonly autoApply?: boolean;
        readonly tools?: readonly AgentTool[];
        readonly confirm?: (call: { name: string; args: unknown }) => boolean | Promise<boolean>;
      };
  readonly beforeAI?: BeforeAI;
  readonly children?: ReactNode;
}

const GhostContext = AIAssistantContext as unknown as React.Context<
  (AIAssistantControls & { ghost?: GhostController | null }) | null
>;

/**
 * Everything AI for one editor, rendered inside `<Editor>`: ghost text, the AI menu (`Mod-j`: actions on the
 * selection or page), the preview-then-commit panel and the agent (`Mod-Shift-j`). The provider talks to YOUR proxy
 * (`@muharrir/ai/server`): no key ever reaches the browser.
 * @example
 * ```tsx
 * import { AIAssistant, openRouter } from "@muharrir/ai";
 * import { Editor } from "@muharrir/react";
 *
 * const provider = openRouter({ endpoint: "/api/ai", models: { default: "openrouter/auto" } });
 * export const Page = () => (
 *   <Editor preset="blocks">
 *     <AIAssistant provider={provider} ghost />
 *   </Editor>
 * );
 * ```
 */
export function AIAssistant({
  provider,
  ghost = true,
  actions,
  agent = true,
  beforeAI,
  children,
}: AIAssistantProps): React.JSX.Element | null {
  const { editor, rootRef } = useEditorContext();
  ensureAIMessages(editor.t);
  const [ui, setUi] = useState<UI>({ kind: "closed" });
  // Gone without being closed (the page changed, the editor went): nobody is left to read the answer.
  useLeave(() => {
    if (ui.kind === "result") ui.session.discard();
  });
  const controller = useMemo(
    () =>
      createAIController(editor, {
        provider,
        ...(actions ? { actions } : {}),
        ...(beforeAI ? { beforeAI } : {}),
      }),
    [editor, provider, actions, beforeAI],
  );
  const [ghostController, setGhostController] = useState<GhostController | null>(null);
  const ghostOptions = typeof ghost === "object" ? ghost : undefined;
  useEffect(() => {
    if (ghost === false || !editor.ghost.enabled) return;
    const g = createGhostController(editor, {
      provider,
      ...(ghostOptions ?? {}),
      ...(beforeAI ? { beforeAI } : {}),
    });
    setGhostController(g);
    return () => {
      g.destroy();
      setGhostController(null);
    };
  }, [editor, provider, ghost, ghostOptions, beforeAI]);

  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  const anchorNow = useCallback((): Anchor | null => {
    if (!editor.isMounted) return null;
    const { from, to } = editor.selection.range();
    return service.anchorFor(from, to);
  }, [editor, service]);
  const agentOn = agent !== false;
  const openMenu = useCallback(() => {
    const anchor = anchorNow();
    if (anchor && editor.isEditable) setUi({ kind: "menu", anchor });
  }, [anchorNow, editor]);
  const openAgent = useCallback(() => {
    const anchor = rootRef.current ?? anchorNow();
    if (agentOn && anchor && editor.isEditable) setUi({ kind: "agent", anchor });
  }, [agentOn, anchorNow, editor, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "j") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) openAgent();
      else openMenu();
    };
    root.addEventListener("keydown", onKey, true);
    return () => root.removeEventListener("keydown", onKey, true);
  }, [rootRef, openMenu, openAgent]);

  const t = editor.t;
  const labelOf = (a: AIAction): string => {
    const key = `ai.action.${a.id}`;
    const text = t.t(key as never);
    return text === key ? a.label : text;
  };
  const available = ui.kind === "menu" ? controller.available() : [];
  const entries: MenuEntry[] = available.map((a) => ({ id: a.id, label: labelOf(a) }));
  const run = (
    action: AIAction,
    anchor: Anchor,
    input: { params?: Record<string, string>; prompt?: string },
  ): void => {
    setUi({ kind: "result", anchor, session: controller.start(action.id, input) });
  };
  const controls = useMemo<AIAssistantControls & { ghost: GhostController | null }>(
    () => ({ openMenu, openAgent, agentEnabled: agentOn, ghost: ghostController }),
    [openMenu, openAgent, agentOn, ghostController],
  );
  const agentOpts = typeof agent === "object" ? agent : {};
  return (
    <GhostContext.Provider value={controls}>
      {children}
      <Menu
        open={ui.kind === "menu"}
        anchor={ui.kind === "menu" ? ui.anchor : null}
        label={t.t("ai.menuLabel")}
        itemRole="menuitem"
        placement="bottom-start"
        offset={8}
        items={
          entries.length > 0
            ? entries
            : [{ id: "none", label: t.t("ai.noActions"), disabled: true }]
        }
        onDismiss={() => {
          setUi({ kind: "closed" });
          editor.focus();
        }}
        onSelect={(id) => {
          const action = available.find((a) => a.id === id);
          if (!action || ui.kind !== "menu") return;
          if (action.freePrompt || (action.params?.length ?? 0) > 0)
            setUi({ kind: "input", action, anchor: ui.anchor });
          else run(action, ui.anchor, {});
        }}
      />
      {ui.kind === "input" ? (
        <AIInput
          editor={editor}
          action={ui.action}
          anchor={ui.anchor}
          onCancel={() => {
            setUi({ kind: "closed" });
            editor.focus();
          }}
          onRun={(input) => run(ui.action, ui.anchor, input)}
        />
      ) : null}
      {ui.kind === "result" ? (
        <AIResultPanel
          editor={editor}
          session={ui.session}
          anchor={ui.anchor}
          onClose={() => setUi({ kind: "closed" })}
        />
      ) : null}
      {ui.kind === "agent" ? (
        <AgentPanel
          editor={editor}
          provider={provider}
          anchor={ui.anchor}
          {...(agentOpts.autoApply !== undefined ? { autoApply: agentOpts.autoApply } : {})}
          {...(agentOpts.tools ? { tools: agentOpts.tools } : {})}
          {...(agentOpts.confirm ? { confirm: agentOpts.confirm } : {})}
          {...(beforeAI ? { beforeAI } : {})}
          onClose={() => setUi({ kind: "closed" })}
        />
      ) : null}
    </GhostContext.Provider>
  );
}

/** A toolbar button that opens the AI menu (put it in `<Toolbar>`'s children). */
export function AIToolbarButton(): React.JSX.Element {
  const ai = useAI();
  const { editor } = useEditorContext();
  return (
    <IconButton
      icon="sparkles"
      label={editor.t.t("ai.menu")}
      shortcut="Mod-j"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ai.openMenu()}
    />
  );
}

/** The "AI suggestions" switch (status bar / settings): turns ghost text on or off for this editor. */
export function AISuggestionsToggle(): React.JSX.Element | null {
  const ctx = useAI() as AIAssistantControls & { ghost?: GhostController | null };
  const { editor } = useEditorContext();
  const ghost = ctx.ghost ?? null;
  const on = useSyncExternalStore(
    ghost?.enabled.subscribe ?? (() => () => undefined),
    ghost?.enabled.getSnapshot ?? (() => false),
    () => false,
  );
  if (!ghost) return null;
  return (
    <label className="muharrir-ai-toggle">
      <input type="checkbox" checked={on} onChange={(e) => ghost.setEnabled(e.target.checked)} />
      <span>{editor.t.t("ai.suggestions")}</span>
    </label>
  );
}
