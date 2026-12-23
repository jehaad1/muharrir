/** Where an action is offered. */
export type ActionScope = "none" | "selection" | "any";
/** What happens to the result: swap the selection, insert below, or just show it. */
export type ActionOutput = "replace" | "insert" | "panel";

/** A parameter the user picks before running an action (tone, language). */
export interface ActionParam {
  readonly name: string;
  /** Label key suffix / literal label. */
  readonly label: string;
  readonly options?: readonly string[];
  /** Allow typing any value (a language the list lacks). */
  readonly free?: boolean;
  readonly default?: string;
}

/** Input of {@link AIAction.prompt}. */
export interface ActionInput {
  readonly selection: string;
  readonly params: Readonly<Record<string, string>>;
  /** What the user typed for free-prompt actions. */
  readonly userPrompt: string;
}

/** An AI action of the menu (`defineAIAction`). */
export interface AIAction {
  readonly id: string;
  /** Default (English) label; the UI looks up `ai.action.<id>` first so locales can translate it. */
  readonly label: string;
  readonly scope: ActionScope;
  readonly output: ActionOutput;
  readonly params?: readonly ActionParam[];
  /** The action needs the user's own words (generate / ask). */
  readonly freePrompt?: boolean;
  readonly temperature?: number;
  /** The task instruction (the document and the selection are attached by the controller). */
  prompt(input: ActionInput): string;
}

/**
 * Declare an action.
 * @example
 * ```tsx
 * import { defineAIAction } from "@muharrir/ai";
 *
 * export const simpler = defineAIAction({
 *   id: "simpler",
 *   label: "Use simpler words",
 *   scope: "selection",
 *   output: "replace",
 *   prompt: () => "Rewrite the text with simpler words.",
 * });
 * ```
 */
export function defineAIAction(action: AIAction): AIAction {
  return action;
}

const ONLY_OUTPUT =
  "Reply with ONLY the resulting text as Markdown: no preamble, no explanation, no surrounding quotes. " +
  "Write in the language and script of the original text unless told otherwise.";

/** The tones offered by "Change tone". */
export const TONES: readonly string[] = [
  "professional",
  "casual",
  "friendly",
  "confident",
  "formal",
  "direct",
  "empathetic",
];

/** The built-in actions (docs/internals/ai.md §A.4). */
export const defaultActions: readonly AIAction[] = [
  defineAIAction({
    id: "generate",
    label: "Generate",
    scope: "none",
    output: "insert",
    freePrompt: true,
    prompt: (i) =>
      `Write what the user asks for and insert it at the caret.\nRequest: ${i.userPrompt}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "continue",
    label: "Continue writing",
    scope: "none",
    output: "insert",
    prompt: () =>
      `Continue writing from where the caret is, matching the style, language and direction of the surrounding text. Write one to three paragraphs.\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "summarize",
    label: "Summarise page",
    scope: "none",
    output: "insert",
    prompt: () =>
      `Summarise the whole document in a short paragraph followed by 3-5 bullet points.\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "outline",
    label: "Create outline",
    scope: "none",
    output: "insert",
    prompt: () =>
      `Create an outline (a nested bullet list) for what this document covers or should cover.\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "rewrite",
    label: "Rewrite",
    scope: "selection",
    output: "replace",
    prompt: (i) =>
      `Rewrite the selected text so it reads better. Keep the meaning and the language.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "shorter",
    label: "Make shorter",
    scope: "selection",
    output: "replace",
    prompt: (i) =>
      `Make the selected text shorter without losing the key points.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "longer",
    label: "Make longer",
    scope: "selection",
    output: "replace",
    prompt: (i) =>
      `Expand the selected text with relevant detail.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "grammar",
    label: "Fix grammar & spelling",
    scope: "selection",
    output: "replace",
    temperature: 0,
    prompt: (i) =>
      `Fix grammar, spelling and punctuation in the selected text. Change nothing else.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "tone",
    label: "Change tone",
    scope: "selection",
    output: "replace",
    params: [{ name: "tone", label: "Tone", options: TONES, default: "professional" }],
    prompt: (i) =>
      `Rewrite the selected text in a ${i.params["tone"] ?? "professional"} tone. Keep the meaning and the language.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "translate",
    label: "Translate",
    scope: "selection",
    output: "replace",
    params: [
      {
        name: "language",
        label: "Language",
        options: [
          "English",
          "Arabic",
          "French",
          "Spanish",
          "German",
          "Turkish",
          "Urdu",
          "Chinese",
          "Japanese",
        ],
        free: true,
        default: "English",
      },
    ],
    prompt: (i) =>
      `Translate the selected text into ${i.params["language"] ?? "English"}. Keep the formatting.\nSelected text:\n${i.selection}\n${ONLY_OUTPUT}`,
  }),
  defineAIAction({
    id: "explain",
    label: "Explain",
    scope: "selection",
    output: "panel",
    prompt: (i) =>
      `Explain the selected text simply, in the same language.\nSelected text:\n${i.selection}`,
  }),
  defineAIAction({
    id: "ask",
    label: "Ask AI…",
    scope: "any",
    output: "replace",
    freePrompt: true,
    prompt: (i) =>
      `${i.selection ? `Apply the request to the selected text and return the replacement.\nSelected text:\n${i.selection}\n` : "Write what the user asks for.\n"}Request: ${i.userPrompt}\n${ONLY_OUTPUT}`,
  }),
];
