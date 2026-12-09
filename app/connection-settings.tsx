import { Pressable, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { ActionRow, BackHeader, EmptyState, PrimaryButton, Surface } from "@/components/hami-primitives";
import { useHami } from "@/lib/hami-context";
import { useColors } from "@/hooks/use-colors";
import { trpc } from "@/lib/trpc";
import { spacing, tap } from "@/lib/design-tokens";

export default function ConnectionSettingsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { partner, removeConnection } = useHami();
  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const removeMutation = trpc.connections.remove.useMutation();
  const utils = trpc.useUtils();
  const connection = connectionsQuery.data?.[0] ?? null;
  const displayName = partner?.name || connection?.peer?.displayName || "Your person";

  if (!partner && !connection) {
    return (
      <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
        <View style={styles.emptyWrap}>
          <EmptyState
            glyph="⌁"
            title="No connected person yet."
            body="Connect with your partner first, then manage your shared details here."
            action={<PrimaryButton label="Invite your person" icon="paperplane.fill" onPress={() => router.push("/invite")} />}
          />
        </View>
      </ScreenContainer>
    );
  }

  const remove = () => showAlert("Remove this connection?", `This will remove ${displayName} and restore your solo private home. Shared chats, gallery photos, and letters stay unreadable afterwards. Your personal account will remain active.`, [
    { text: "Keep connection", style: "cancel" },
    {
      text: "Remove", style: "destructive", onPress: () => {
        void (async () => {
          try {
            if (connection) await removeMutation.mutateAsync({ connectionId: connection.id });
          } catch {
            showAlert("Could not remove", "Please check your connection and try again.");
            return;
          }
          removeConnection();
          void utils.connections.list.invalidate();
          router.replace("/");
        })();
      },
    },
  ]);

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "bottom", "left", "right"]}>
      <BackHeader eyebrow="CONNECTION SETTINGS" title="Your shared space" subtitle="Manage who appears in your relationship story." onBack={() => router.back()} />
      <Surface style={styles.card}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>{displayName}</Text>
        {partner ? <Text style={[styles.cardBody, { color: colors.muted }]}>{[partner.relationshipType, partner.relationshipSubLabel, partner.relationshipType === "Partner" ? partner.relationshipStartDate : partner.birthday ? `Birthday ${partner.birthday}` : ""].filter(Boolean).join(" · ")}</Text> : null}
        {connection?.peer ? <Text style={[styles.cardBody, { color: colors.muted }]}>Connected account{connection.peer.username ? ` · @${connection.peer.username}` : ""}</Text> : null}
        <Text style={[styles.cardBody, { color: colors.muted }]}>{partner?.bio || "No private details added yet."}</Text>
      </Surface>
      <PrimaryButton label="Edit details" icon="pencil" onPress={() => router.push("/partner-setup")} />
      <View style={styles.galleryGap}>
        <ActionRow icon="▧" title="Open shared gallery" detail="View and add connected memories" onPress={() => router.push("/gallery")} />
      </View>
      <Pressable onPress={remove} accessibilityRole="button" style={styles.remove}>
        <Text style={[styles.removeText, { color: colors.error }]}>Remove connection</Text>
        <Text style={[styles.removeHint, { color: colors.muted }]}>Your account and private profile will stay active.</Text>
      </Pressable>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  emptyWrap: { flex: 1, justifyContent: "center", paddingBottom: 60 },
  card: { padding: 17, marginVertical: spacing.xl },
  cardTitle: { fontSize: 20, lineHeight: 26, fontWeight: "800" },
  cardBody: { fontSize: 13, lineHeight: 19, marginTop: 7 },
  galleryGap: { marginTop: spacing.md },
  remove: { alignItems: "center", justifyContent: "center", minHeight: tap.min, paddingVertical: spacing.lg, marginTop: spacing.sm },
  removeText: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  removeHint: { fontSize: 11, lineHeight: 15, marginTop: 5 },
});