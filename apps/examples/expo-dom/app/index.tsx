import { build } from "@muharrir/core";
import {
  checkDomProps,
  createSnapshotClient,
  type DomEditorHandle,
  type DomEditorProps,
} from "@muharrir/expo";
import type { DOMImperativeFactory } from "expo/dom";
import { useMemo, useRef } from "react";
import { AccessibilityInfo, Button, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import RichEditor from "../components/RichEditor.dom";
import { getAuthToken, savePage, searchUsers, signUpload } from "../lib/native";

const PAGE_ID = "welcome";

export default function Screen(): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme();
  const ref = useRef<(DOMImperativeFactory & DomEditorHandle) | null>(null);
  // Reads are request/response: the handle returns void, the answer comes back through `onEvent`.
  const reads = useMemo(
    () => createSnapshotClient({ send: (id) => ref.current?.requestSnapshot(id) }),
    [],
  );
  const content = useMemo(
    () => build.doc(build.h(1, build.text("Welcome")), build.p(build.text("Edit me."))),
    [],
  );
  const props: DomEditorProps = {
    preset: "blocks",
    locale: "en",
    theme: scheme === "dark" ? "dark" : "light",
    content,
    documentKey: PAGE_ID,
    safeArea: insets,
    onChange: (json) => savePage(PAGE_ID, json),
    signUpload,
    searchUsers,
    getAuthToken,
    onEvent: (e) => {
      reads.handle(e);
    },
  };
  if (__DEV__) {
    // Names anything Expo would drop or reject (functions outside the actions, Date, File, cycles).
    for (const problem of checkDomProps({ ...props }))
      console.warn("[muharrir]", problem.path, problem.kind);
  }
  return (
    <View style={{ flex: 1 }}>
      <RichEditor
        ref={ref}
        dom={{ style: { flex: 1 }, hideKeyboardAccessoryView: true }}
        reducedMotion={false}
        {...props}
      />
      <Button
        title="Read the document"
        onPress={async () => {
          const json = await reads.request();
          void AccessibilityInfo.announceForAccessibility(`${JSON.stringify(json).length} bytes`);
        }}
      />
    </View>
  );
}
