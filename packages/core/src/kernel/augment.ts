import "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    muharrir: { [name: string]: (...args: never[]) => ReturnType };
  }
}
