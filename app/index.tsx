import { StyleSheet, View } from "react-native";
import { Redirect } from "expo-router";

import { LoadingState } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";

export default function EntryScreen() {
  const colors = useColors();
  const account = useAccount();

  if (!account.isReady) {
    return <View style={[styles.loading, { backgroundColor: colors.background }]}><LoadingState label="Opening your private home…" /></View>;
  }

  if (!account.isSignedIn) return <Redirect href="/auth" />;
  if (!account.emailVerified) return <Redirect href="/verify-email" />;
  if (account.e2eeStatus === "needs-setup") return <Redirect href="/setup-recovery" />;
  if (account.e2eeStatus === "locked") return <Redirect href="/restore-keys" />;
  if (!account.hamiProfile) return <Redirect href="/profile-setup" />;
  return <Redirect href="/(tabs)" />;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
});
