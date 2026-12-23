import { createContext, useContext } from "react";

/** What UI parts can ask of the surrounding `<AIAssistant>`. */
export interface AIAssistantControls {
  /** Open the AI actions menu at the selection (`Mod-j`). */
  openMenu(): void;
  /** Open the agent panel (`Mod-Shift-j`). */
  openAgent(): void;
  /** Whether the agent is offered. */
  readonly agentEnabled: boolean;
}

/** React context of {@link AIAssistantControls}. */
export const AIAssistantContext: React.Context<AIAssistantControls | null> =
  createContext<AIAssistantControls | null>(null);

/**
 * The controls of the nearest `<AIAssistant>`; throws outside one.
 * @example
 * ```tsx
 * import { useAI } from "@muharrir/ai";
 *
 * export const Ask = () => <button type="button" onClick={useAI().openMenu}>Ask AI</button>;
 * ```
 */
export function useAI(): AIAssistantControls {
  const ctx = useContext(AIAssistantContext);
  if (!ctx) throw new Error("useAI() needs an <AIAssistant> above it.");
  return ctx;
}
