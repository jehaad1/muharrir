import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function Layout(): React.JSX.Element {
  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ title: "Muharrir" }} />
    </SafeAreaProvider>
  );
}
