// Packages of other people that the guides mention and this repository does not install (see `check-snippets.ts`).
declare module "@aws-sdk/client-s3";
declare module "@aws-sdk/s3-request-presigner";
declare module "@clerk/nextjs/server";
declare module "convex/server";
declare module "*/_generated/server";
declare module "*.css?inline" {
  const css: string;
  export default css;
}
declare module "expo/dom" {
  import type { DependencyList, Ref } from "react";
  export type DOMImperativeFactory = Record<string, (...args: never[]) => void>;
  export function useDOMImperativeHandle<T extends DOMImperativeFactory>(
    ref: Ref<T>,
    init: () => T,
    deps?: DependencyList,
  ): void;
}
declare module "@/components/RichEditor.dom" {
  import type { DomEditorHandle } from "@muharrir/expo";
  import type { DomEditorWebProps } from "@muharrir/expo/dom";
  import type { DOMImperativeFactory } from "expo/dom";
  import type { ComponentType, Ref } from "react";

  const RichEditor: ComponentType<
    DomEditorWebProps & { ref?: Ref<DOMImperativeFactory & DomEditorHandle>; dom?: object }
  >;
  export default RichEditor;
}
