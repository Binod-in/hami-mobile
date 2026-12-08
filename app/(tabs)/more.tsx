import { useState } from "react";
import { useRouter } from "expo-router";
import { Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { ActionRow, Avatar, BottomSheet, HamiInput, HamiTextArea, IconButton, Pill, PrimaryButton, ScreenTitle, SectionHeading, SheetHeader, Surface, TextButton } from "@/components/hami-primitives";
import { giftOptions, useHami, getDaysUntilNextDate, type Gift } from "@/lib/hami-context";
import { daysUntilAnniversary, initialsFor } from "@/lib/utils";
import { useColors } from "@/hooks/use-colors";
import { useAccount } from "@/lib/account-context";
import { plum, radius, shadows, spacing } from "@/lib/design-tokens";

type Panel = "connect" | "dates" | "letters" | "gifts" | "privacy" | "password" | "delete" | "goals" | null;

export default function MoreScreen() {
  const colors = useColors();
  const router = useRouter();
  const { profile, signOut, deleteAccount, changePassword, exportData } = useAccount();
  const { connectionRequested, requestConnection, letters, sendLetter, lastGift, sendGift, partner } = useHami();
  const initials = initialsFor(profile?.displayName, "YOU");
  const [panel, setPanel] = useState<Panel>(null);
  const [letterTitle, setLetterTitle] = useState("");
  const [letterBody, setLetterBody] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [selectedGift, setSelectedGift] = useState<Gift | null>(null);
  const [notifications, setNotifications] = useState(true);

  const closePanel = () => setPanel(null);
  const handleSignOut = () => { signOut(); closePanel(); router.replace("/auth"); };
  const handleDeleteAccount = () => setPanel("delete");
  const doDeleteAccount = async () => {
    if (!deletePassword) {
      Alert.alert("Enter your password", "Confirm account deletion with your current password.");
      return;
    }
    const result = await deleteAccount(deletePassword);
    if (!result.ok) {
      Alert.alert("Could not delete", result.error ?? "Please try again.");
      return;
    }
    setDeletePassword("");
    closePanel();
    router.replace("/auth");
  };
  const doChangePassword = async () => {
    if (newPassword.length < 10 || newPassword !== confirmPassword) {
      Alert.alert("Check your passwords", "Use at least 10 characters and make both entries match.");
      return;
    }
    const result = await changePassword(currentPassword, newPassword);
    if (!result.ok) {
      Alert.alert("Could not change password", result.error ?? "Please try again.");
      return;
    }
    setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setPanel(null);
  };
  const doExport = async () => {
    try {
      const data = await exportData();
      await Share.share({ message: JSON.stringify(data) });
    } catch {
      Alert.alert("Export failed", "Please check your connection and try again.");
    }
  };
  const createLetter = () => {
    if (!letterTitle.trim() || !letterBody.trim()) return;
    sendLetter(letterTitle.trim(), letterBody.trim(), "Open anytime", false);
    setLetterTitle(""); setLetterBody(""); setPanel(null);
  };
  const sheetEyebrow = panel === "connect" ? "PRIVATE CONNECTION" : panel === "dates" ? "YOUR SHARED CALENDAR" : panel === "letters" ? "WRITE FOR LATER" : panel === "gifts" ? "SEND A LITTLE LOVE" : panel === "privacy" || panel === "password" || panel === "delete" ? "YOUR ACCOUNT" : "KEEP GROWING TOGETHER";
  const sheetTitle = panel === "connect" ? "Connect" : panel === "dates" ? "Important dates" : panel === "letters" ? "A new letter" : panel === "gifts" ? "Virtual gifts" : panel === "privacy" ? "Profile & privacy" : panel === "password" ? "Change password" : panel === "delete" ? "Delete account" : "Together, on purpose";

  return (
    <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <ScreenTitle eyebrow="YOUR PRIVATE HOME" title="More" subtitle="The little things that keep you close" right={<IconButton name="ellipsis" accessibilityLabel="More options" onPress={() => {}} />} />
        <View style={styles.profileCard}>
          <View style={styles.profileTop}>
            <Avatar initials={initials} size={56} />
            <View style={styles.profileCopy}>
              <Text style={styles.profileName}>{profile?.displayName || "Your shared home"}</Text>
              <Text style={styles.profileHandle}>Your shared home · Private</Text>
            </View>
            <Pill label={connectionRequested ? "PENDING" : "PRIVATE"} color="#4A9276" />
          </View>
          <Text style={styles.profileQuote}>“Far apart. Still together.”</Text>
        </View>

        <View style={styles.section}>
          <SectionHeading title="Stay connected" />
          <ActionRow icon="♥" title={partner ? "Partner profile" : "Add your person"} detail={partner ? `${partner.name} · ${partner.relationshipType}` : "Add their name, photo, details, and start date"} onPress={() => router.push("/partner-setup")} />
          <ActionRow icon="↗" title="Invite your person" detail="Create a private link for their own account" onPress={() => router.push("/invite")} />
          <ActionRow icon="▧" title="Shared gallery" detail={partner ? "Add and view photos together" : "Available after connection"} onPress={() => router.push("/gallery")} />
          <ActionRow icon="⌁" title="Connect with someone" detail={connectionRequested ? "Request sent · waiting for them" : "Share your KURA code or invite link"} onPress={() => setPanel("connect")} />
          <ActionRow icon="♡" title="Important dates" detail={partner ? `${daysUntilAnniversary(partner.relationshipStartDate)} days until your anniversary` : "Add a story start date to see your countdown"} onPress={() => setPanel("dates")} />
          <ActionRow icon="✉" title="Letters" detail={`${letters.length} private notes · write for later`} onPress={() => setPanel("letters")} />
          <ActionRow icon="✦" title="Virtual gifts" detail={lastGift ? `Last sent: ${lastGift.name}` : "Send a free little surprise"} onPress={() => setPanel("gifts")} />
        </View>
        <View style={styles.section}>
          <SectionHeading title="Build a life together" />
          <ActionRow icon="☑" title="Shared bucket list" detail="3 of 8 dreams checked off" onPress={() => setPanel("goals")} />
          <ActionRow icon="◌" title="Shared goals" detail="Save, study, travel, grow" onPress={() => setPanel("goals")} />
          <ActionRow icon="⌾" title="Shared calendar" detail="Birthdays, trips, and reminders" onPress={() => setPanel("dates")} />
          <ActionRow icon="＋" title="Coming next" detail="Groups, realtime sync, notifications, and more" onPress={() => setPanel("goals")} />
        </View>
        <View style={styles.section}>
          <SectionHeading title="Your space" />
          <ActionRow icon="◎" title="Profile & privacy" detail="Visibility, location, and notifications" onPress={() => setPanel("privacy")} />
          {partner ? <ActionRow icon="⚙" title="Connection settings" detail="Edit or remove your shared space" onPress={() => router.push("/connection-settings")} /> : null}
          <ActionRow icon="♥" title="Replay welcome" detail="Remember what HAMI is for" onPress={() => router.push("/onboarding")} />
        </View>
        <Text style={[styles.version, { color: colors.muted }]}>HAMI · A private digital home for people you love</Text>
      </ScrollView>

      <Modal visible={Boolean(panel)} animationType="slide" transparent onRequestClose={closePanel}>
        <BottomSheet>
          <SheetHeader eyebrow={sheetEyebrow} title={sheetTitle} onClose={closePanel} />

          {panel === "connect" ? (
            <View>
              <View style={[styles.codeCard, { backgroundColor: colors.soft }]}>
                <Text style={[styles.codeLabel, { color: colors.foreground }]}>YOUR KURA CODE</Text>
                <Text style={[styles.code, { color: colors.foreground }]}>KURA–7X92AB</Text>
                <Text style={[styles.codeHint, { color: colors.foreground }]}>Share this only with someone you trust.</Text>
              </View>
              <HamiInput placeholder="Enter someone’s KURA code" />
              <PrimaryButton label={connectionRequested ? "Request sent" : "Send connection request"} icon={connectionRequested ? "checkmark" : "paperplane.fill"} onPress={requestConnection} />
            </View>
          ) : null}
          {panel === "dates" ? (
            <View>
              <Surface style={styles.dateCard}>
                <View style={[styles.dateIcon, { backgroundColor: colors.soft }]}><Text style={[styles.dateEmoji, { color: colors.primary }]}>♥</Text></View>
                <View style={styles.dateCopy}><Text style={[styles.dateTitle, { color: colors.foreground }]}>Our anniversary</Text><Text style={[styles.dateMeta, { color: colors.muted }]}>August 08 · every year</Text></View>
                <Text style={[styles.dateCountdown, { color: colors.primary }]}>{getDaysUntilNextDate(8, 8)}d</Text>
              </Surface>
              <Surface style={styles.dateCard}>
                <View style={[styles.dateIcon, { backgroundColor: colors.peach }]}><Text style={[styles.dateEmoji, { color: colors.primary }]}>✦</Text></View>
                <View style={styles.dateCopy}><Text style={[styles.dateTitle, { color: colors.foreground }]}>Their birthday</Text><Text style={[styles.dateMeta, { color: colors.muted }]}>November 17 · every year</Text></View>
                <Text style={[styles.dateCountdown, { color: colors.warning }]}>{getDaysUntilNextDate(11, 17)}d</Text>
              </Surface>
              <PrimaryButton label="Add an important date" icon="plus" onPress={() => {}} />
            </View>
          ) : null}
          {panel === "letters" ? (
            <View>
              <HamiInput value={letterTitle} onChangeText={setLetterTitle} placeholder="Give your letter a title" />
              <HamiTextArea value={letterBody} onChangeText={setLetterBody} placeholder="Write something they can keep..." style={styles.letterArea} />
              <Text style={[styles.helper, { color: colors.muted }]}>You can send it now or save it for a future date.</Text>
              <PrimaryButton label="Keep this letter" icon="bookmark.fill" onPress={createLetter} />
            </View>
          ) : null}
          {panel === "gifts" ? (
            <View>
              <Text style={[styles.helper, { color: colors.muted }]}>Free gifts for the moments words can’t quite hold.</Text>
              <View style={styles.giftGrid}>
                {giftOptions.map((gift) => (
                  <Pressable
                    key={gift.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedGift?.id === gift.id }}
                    onPress={() => setSelectedGift(gift)}
                    style={[styles.giftCard, { backgroundColor: selectedGift?.id === gift.id ? colors.soft : colors.surface, borderColor: selectedGift?.id === gift.id ? colors.primary : colors.border }]}
                  >
                    <Text style={[styles.giftEmoji, { color: colors.primary }]}>{gift.emoji}</Text>
                    <Text style={[styles.giftName, { color: colors.foreground }]}>{gift.name}</Text>
                  </Pressable>
                ))}
              </View>
              <PrimaryButton label={selectedGift ? `Send ${selectedGift.name.toLowerCase()}` : "Choose a gift"} icon="gift.fill" onPress={() => { if (selectedGift) { sendGift(selectedGift); setSelectedGift(null); setPanel(null); } }} />
            </View>
          ) : null}
          {panel === "goals" ? (
            <View>
              <View style={[styles.progressCard, shadows.card, { backgroundColor: colors.lavender }]}>
                <Text style={[styles.progressLabel, { color: colors.foreground }]}>THIS MONTH’S SHARED INTENTION</Text>
                <Text style={[styles.progressTitle, { color: colors.foreground }]}>Plan your next date</Text>
                <View style={[styles.progressTrack, { backgroundColor: colors.border }]}><View style={[styles.progressFill, { backgroundColor: colors.primary, width: "68%" }]} /></View>
                <Text style={[styles.progressMeta, { color: colors.foreground }]}>4 of 6 steps completed</Text>
              </View>
              <ActionRow icon="＋" title="Add a dream" detail="Something to look forward to" onPress={() => {}} />
              <ActionRow icon="✓" title="Mark a moment complete" detail="Celebrate the small wins" onPress={() => {}} />
            </View>
          ) : null}
          {panel === "password" ? (
            <View>
              <Text style={[styles.helper, { color: colors.muted }]}>Choose a new password for your HAMI account. Your password is never shown in your profile.</Text>
              <HamiInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry placeholder="Current password" />
              <HamiInput value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder="New password (10+ characters)" />
              <HamiInput value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry placeholder="Confirm new password" />
              <PrimaryButton label="Save new password" icon="lock.fill" onPress={doChangePassword} />
            </View>
          ) : null}
          {panel === "delete" ? (
            <View>
              <Text style={[styles.helper, { color: colors.muted }]}>This permanently deletes your account, profile, messages, memories, and photos. This cannot be undone.</Text>
              <HamiInput value={deletePassword} onChangeText={setDeletePassword} secureTextEntry placeholder="Confirm with your password" />
              <PrimaryButton label="Delete forever" icon="trash.fill" variant="destructive" onPress={doDeleteAccount} />
            </View>
          ) : null}
          {panel === "privacy" ? (
            <View>
              <Surface style={styles.settingRow}>
                <View style={styles.settingCopy}><Text style={[styles.settingTitle, { color: colors.foreground }]}>Profile visible to connections</Text><Text style={[styles.settingText, { color: colors.muted }]}>Only accepted connections can see it.</Text></View>
                <Switch value={true} onValueChange={() => {}} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#FFFFFF" />
              </Surface>
              <Surface style={styles.settingRow}>
                <View style={styles.settingCopy}><Text style={[styles.settingTitle, { color: colors.foreground }]}>Location sharing</Text><Text style={[styles.settingText, { color: colors.muted }]}>Off by default. No one is tracking you.</Text></View>
                <Switch value={false} onValueChange={() => {}} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#FFFFFF" />
              </Surface>
              <Surface style={styles.settingRow}>
                <View style={styles.settingCopy}><Text style={[styles.settingTitle, { color: colors.foreground }]}>Notifications</Text><Text style={[styles.settingText, { color: colors.muted }]}>Messages, dates, and letters.</Text></View>
                <Switch value={notifications} onValueChange={setNotifications} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#FFFFFF" />
              </Surface>
              <ActionRow icon="◎" title="Edit profile" detail="Name, username, and connection type" onPress={() => { closePanel(); router.push("/profile-settings"); }} />
              <ActionRow icon="⚙" title="Change password" detail="Keep your account secure" onPress={() => setPanel("password")} />
              <ActionRow icon="↗" title="Export my data" detail="Download everything HAMI stores about you" onPress={doExport} />
              <View style={styles.logoutGap}>
                <PrimaryButton label="Log out" icon="rectangle.portrait.and.arrow.right" onPress={handleSignOut} />
              </View>
              <TextButton label="Delete account" tone="error" onPress={handleDeleteAccount} />
              <Text style={[styles.privacyFooter, { color: colors.muted }]}>Deleting your account permanently removes your data. Only you two can read what you shared.</Text>
            </View>
          ) : null}
        </BottomSheet>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 34 },
  profileCard: { backgroundColor: plum.bg, borderRadius: 25, padding: spacing.lg, minHeight: 143 },
  profileTop: { flexDirection: "row", alignItems: "center" },
  profileCopy: { flex: 1, marginLeft: spacing.md },
  profileName: { color: plum.text, fontSize: 17, lineHeight: 22, fontWeight: "800" },
  profileHandle: { color: plum.muted, fontSize: 12, lineHeight: 16, marginTop: 5 },
  profileQuote: { color: plum.body, fontSize: 13, lineHeight: 18, fontStyle: "italic", marginTop: spacing.xl },
  section: { marginTop: spacing.xl },
  version: { textAlign: "center", fontSize: 11, lineHeight: 15, marginTop: spacing.lg, letterSpacing: 0.3 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.985 }] },
  codeCard: { borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.md },
  codeLabel: { fontSize: 11, lineHeight: 15, letterSpacing: 1.5, fontWeight: "800" },
  code: { fontSize: 25, lineHeight: 30, letterSpacing: 2.5, fontWeight: "800", marginTop: 9 },
  codeHint: { fontSize: 12, lineHeight: 16, marginTop: spacing.sm },
  helper: { fontSize: 13, lineHeight: 19, marginBottom: spacing.lg },
  dateCard: { flexDirection: "row", alignItems: "center", padding: 14, marginBottom: 10 },
  dateIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dateEmoji: { fontSize: 20 },
  dateCopy: { flex: 1, marginLeft: 11 },
  dateTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  dateMeta: { fontSize: 12, lineHeight: 16, marginTop: 3 },
  dateCountdown: { fontSize: 16, lineHeight: 21, fontWeight: "800" },
  letterArea: { minHeight: 132 },
  giftGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9, marginBottom: 17 },
  giftCard: { flexGrow: 1, flexBasis: "30%", minHeight: 88, borderWidth: 1, borderRadius: 17, alignItems: "center", justifyContent: "center", paddingVertical: 10 },
  giftEmoji: { fontSize: 28, marginBottom: 5 },
  giftName: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  progressCard: { borderRadius: radius.lg, padding: 17, marginBottom: spacing.md },
  progressLabel: { fontSize: 11, lineHeight: 15, letterSpacing: 1.3, fontWeight: "800" },
  progressTitle: { fontSize: 17, lineHeight: 22, fontWeight: "800", marginTop: 9 },
  progressTrack: { height: 7, borderRadius: 4, marginTop: spacing.lg, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  progressMeta: { fontSize: 12, lineHeight: 16, marginTop: spacing.sm },
  settingRow: { flexDirection: "row", alignItems: "center", marginBottom: 10, padding: 15 },
  settingCopy: { flex: 1, paddingRight: spacing.sm },
  settingTitle: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  settingText: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  logoutGap: { marginTop: spacing.sm },
  privacyFooter: { fontSize: 12, lineHeight: 17, marginTop: spacing.sm, textAlign: "center" },
});
