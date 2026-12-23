import { builtinFeatureList } from "@muharrir/core";
import { Content as ContentBase, type ContentProps } from "./content.tsx";

/**
 * Static, SSR/RSC-safe renderer with every built-in feature (no editor, no hooks, no effects, ≈ 0.07 ms / 0.8 KB per
 * message). Use it for chat history, comments, previews and published pages; mount an editor only on intent.
 * `@muharrir/react/lean` has a `Content` that renders only the features you give it.
 * @example
 * ```tsx
 * import { Content } from "@muharrir/react/ssr";
 *
 * export const Article = () => <Content content={doc} />;
 * ```
 */
export function Content(props: ContentProps): React.JSX.Element {
  return <ContentBase catalogue={builtinFeatureList} {...props} />;
}
