import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { PrimaryButton } from "@/components/hami-primitives";
import { useAccount } from "@/lib/account-context";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";

type State = "working" | "accepted" | "invalid" | "login-needed";

export default function ConnectRoute() {
  const colors = useColors();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { isReady, isSignedIn } = useAccount();
  const acceptMutation = trpc.connections.acceptInvite.useMutation();
  const utils = trpc.useUtils();
  const [state, setState] = useState<State>("working");
  const [detail, setDetail] = useState("");

  useEffect(() => {
    if (!isReady) return;
    if (!code) {
      setState("invalid");
      setDetail("Ask your person to generate another invite link and share it with you privately.");
      return;
    }
    if (!isSignedIn) {
      setState("login-needed");
      return;
    }
    let cancelled = false;
    void acceptMutation.mutateAsync({ code: String(code) }).then(
      () => {
        if (cancelled) return;
        void utils.connections.list.invalidate();
        setState("accepted");
      },
      (error: unknown) => {
        if (cancelled) return;
        const message = (error as { message?: string })?.message;
        setDetail(typeof message === "string" && message ? message : "That invite code is not valid.");
        setState("invalid");
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn, code]);

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <View style={styles.center}>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>HAMI INVITE</Text>
        {state === "working" ? (
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Checking your invite…</Text>
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          </View>
        ) : state === "accepted" ? (
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>You&apos;re connected.</Text>
            <Text style={[styles.body, { color: colors.muted }]}>Add their profile details so both people share one private story.</Text>
            <PrimaryButton label="Continue to partner setup" icon="heart.fill" onPress={() => router.push("/partner-setup")} />
          </View>
        ) : state === "login-needed" ? (
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Log in to accept this invite.</Text>
            <Text style={[styles.body, { color: colors.muted }]}>Your invite code is saved — create your account or log in, then accept it.</Text>
            <PrimaryButton label="Continue to login" icon="lock.fill" onPress={() => router.replace(`/invite?code=${encodeURIComponent(String(code))}`)} />
          </View>
        ) : (
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>This invite needs a fresh code.</Text>
            <Text style={[styles.body, { color: colors.muted }]}>{detail}</Text>
            <PrimaryButton label="Create a new invite" icon="link" onPress={() => router.push("/invite")} />
          </View>
        )}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", paddingBottom: 80 },
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6, marginBottom: 8 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  body: { fontSize: 14, lineHeight: 21, marginTop: 12, marginBottom: 24 },
  loader: { marginTop: 24 },
});
