/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export {
  type ActionInput,
  type ActionOutput,
  type ActionParam,
  type ActionScope,
  type AIAction,
  defaultActions,
  defineAIAction,
  TONES,
} from "./actions.ts";
export {
  type AgentEvent,
  type AgentFinish,
  type AgentResult,
  type AgentRun,
  type AgentRunOptions,
  type ReviewItem,
  type ReviewQueue,
  runAgent,
} from "./agent.ts";
export {
  type AIContext,
  buildContext,
  CHARS_PER_TOKEN,
  type ContextOptions,
  DATA_NOT_INSTRUCTIONS,
} from "./context.ts";
export {
  type DatabaseToolSource,
  databaseTools,
  type ToolCondition,
  type ToolField,
  type ToolQuery,
} from "./database-tool.ts";
export { type BeforeAI, gateAI } from "./gate.ts";
export {
  cleanCompletion,
  createGhostController,
  type GhostController,
  type GhostOptions,
} from "./ghost-controller.ts";
export { AI_MESSAGES, type AIMessages, ensureAIMessages } from "./i18n/index.ts";
export { type OpenRouterOptions, openRouter } from "./openrouter.ts";
export {
  type AIFeature,
  type AIMessage,
  type AIProvider,
  type AIRequest,
  type AIResult,
  type AIStreamEvent,
  type AIToolSpec,
  collect,
  type FinishReason,
  type JSONSchema,
  untilAborted,
} from "./protocol.ts";
export { type ScriptedTurn, scriptedProvider } from "./scripted.ts";
export {
  type AIController,
  type AIControllerOptions,
  type AISession,
  type AISessionState,
  createAIController,
  type StartInput,
} from "./session.ts";
export { createSseParser, type SseEvent } from "./sse.ts";
export {
  autoClose,
  createMarkdownPreview,
  type MarkdownPreviewOptions,
  type PreviewState,
} from "./stream-markdown.ts";
export {
  type AgentTool,
  builtinTools,
  defineAgentTool,
  type ToolContext,
  type ToolResult,
  toSpec,
} from "./tools.ts";
export { AgentPanel, type AgentPanelProps } from "./ui/agent-panel.tsx";
export {
  AIAssistant,
  type AIAssistantProps,
  AISuggestionsToggle,
  AIToolbarButton,
} from "./ui/ai-assistant.tsx";
export { AIAssistantContext, type AIAssistantControls, useAI } from "./ui/ai-context.tsx";
export { AIInput, type AIInputProps } from "./ui/ai-input.tsx";
export { AIResultPanel, type AIResultPanelProps } from "./ui/ai-result.tsx";
export { aiErrorText } from "./ui/error-text.ts";
export { validateArgs } from "./validate.ts";
