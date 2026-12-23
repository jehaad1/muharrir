import { article, chat, comment, inline, mini, type Profile } from "@muharrir/core/profiles";
import type { ComponentType } from "react";
import { ChatComposer as ChatComposerBase, type ChatComposerProps } from "./chat/chat-composer.tsx";
import { Editor, type EditorProps } from "./components/editor.tsx";
import { CatalogueContext } from "./context/catalogue.ts";

// Ready-made small editors: each one pulls in only the features of its profile (`@muharrir/core/profiles`), so a comment
// box or a chat input does not ship tables, media or databases. Same props as `<Editor>` minus `preset` and
// `catalogue`; the data is the same as in `blocks`, so upgrading a field to a bigger editor needs no migration.

/** Props of the profile editors. */
export type ProfileEditorProps = Omit<EditorProps, "preset" | "catalogue">;

function profileEditor(profile: Profile): (props: ProfileEditorProps) => React.JSX.Element {
  return function ProfileEditor(props: ProfileEditorProps): React.JSX.Element {
    return <Editor {...props} preset={profile.preset} catalogue={profile.catalogue} />;
  };
}

/**
 * One line of formatted text (labels, titles).
 * @example
 * ```tsx
 * import { InlineEditor } from "@muharrir/react/profiles";
 *
 * export const Title = () => <InlineEditor placeholder="Title" />;
 * ```
 */
export const InlineEditor: (props: ProfileEditorProps) => React.JSX.Element = profileEditor(inline);
/**
 * Marks only (bold, italic, underline, strike, code, links).
 * @example
 * ```tsx
 * import { MiniEditor } from "@muharrir/react/profiles";
 *
 * export const Bio = () => <MiniEditor placeholder="About you" />;
 * ```
 */
export const MiniEditor: (props: ProfileEditorProps) => React.JSX.Element = profileEditor(mini);
/**
 * Message composer: marks, quotes, lists, code, mentions, emoji.
 * @example
 * ```tsx
 * import { ChatEditor } from "@muharrir/react/profiles";
 *
 * export const Message = () => <ChatEditor placeholder="Message" />;
 * ```
 */
export const ChatEditor: (props: ProfileEditorProps) => React.JSX.Element = profileEditor(chat);
/**
 * Comments: chat plus task lists and highlight.
 * @example
 * ```tsx
 * import { CommentEditor } from "@muharrir/react/profiles";
 *
 * export const Reply = () => <CommentEditor placeholder="Write a reply" />;
 * ```
 */
export const CommentEditor: (props: ProfileEditorProps) => React.JSX.Element =
  profileEditor(comment);
/**
 * Long-form text without tables, databases or nested blocks.
 * @example
 * ```tsx
 * import { ArticleEditor } from "@muharrir/react/profiles";
 *
 * export const Post = () => <ArticleEditor content={doc} toolbar />;
 * ```
 */
export const ArticleEditor: (props: ProfileEditorProps) => React.JSX.Element =
  profileEditor(article);

/** The chat message composer with only the `chat` profile's features. */
export const ChatComposer: ComponentType<ChatComposerProps> = function ChatComposer(
  props: ChatComposerProps,
): React.JSX.Element {
  return (
    <CatalogueContext.Provider value={chat.catalogue}>
      <ChatComposerBase {...props} />
    </CatalogueContext.Provider>
  );
};
export type { Profile };
