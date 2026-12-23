// Type stubs for the parts of Expo / React Native the example touches. They exist so that this repository can check the
// example against the CURRENT @muharrir/* types without installing Expo (see packages/expo/tests/example.test.ts); a real
// project uses the real packages and does not need this folder.
declare const __DEV__: boolean;
declare module "expo/dom" {
  export interface DOMImperativeFactory {
    readonly [method: string]: (...args: never[]) => void;
  }
  export function useDOMImperativeHandle<T extends DOMImperativeFactory>(
    ref: import("react").Ref<T> | undefined,
    init: () => T,
    deps?: readonly unknown[],
  ): void;
}
declare module "react-native" {
  import type { ReactNode } from "react";
  export const View: (props: {
    style?: object;
    children?: ReactNode;
  }) => import("react").JSX.Element;
  export const Button: (props: {
    title: string;
    onPress?: () => void | Promise<void>;
  }) => import("react").JSX.Element;
  export function useColorScheme(): "light" | "dark" | null | undefined;
  export const AccessibilityInfo: { announceForAccessibility(text: string): void };
}
declare module "react-native-safe-area-context" {
  import type { ReactNode } from "react";
  export function useSafeAreaInsets(): { top: number; right: number; bottom: number; left: number };
  export const SafeAreaProvider: (props: { children?: ReactNode }) => import("react").JSX.Element;
}
declare module "expo-router" {
  export const Stack: (props: { screenOptions?: object }) => import("react").JSX.Element;
}
