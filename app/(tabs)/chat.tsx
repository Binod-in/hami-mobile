import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { Avatar, EmptyState, IconButton, ScreenTitle } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { radius, tap } from "@/lib/design-tokens";
import { useAccount } from "@/lib/account-context";
import {
  decryptMedia,
  decryptText,
  encryptMedia,
  encryptText,
  HamiCryptoError,
  isUnlocked,
} from "@/lib/hami-crypto";
import { decodeAndValidateImage, pickImageFile } from "@/lib/media-picker";
import { bytesToBase64 } from "@/shared/crypto";
import { initialsFor } from "@/lib/utils";
import { isRealtimeAvailable, trpc } from "@/lib/trpc";

type DecryptedMessage = {
  id: string;
  fromMe: boolean;
  time: string;
  text: string | null;
  locked: boolean;
  imageUri: string | null;
  imagePending: boolean;
  readByPeer: boolean;
};

function Bubble({ message }: { message: DecryptedMessage }) {
  const colors = useColors();
  const mine = message.fromMe;
  return (
    <View style={[styles.bubbleRow, mine && styles.bubbleRowMe]}>
      {!mine ? <Avatar initials="SP" size={30} online /> : null}
      <View style={[styles.bubble, mine ? { backgroundColor: colors.primary } : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}>
        {message.imagePending ? <Text style={[styles.bubbleText, { color: mine ? colors.onPrimary : colors.muted }]}>Decrypting photo…</Text> : null}
        {message.imageUri ? <Image source={{ uri: message.imageUri }} style={styles.messageImage} resizeMode="cover" /> : null}
        {message.text ? <Text style={[styles.bubbleText, { color: mine ? colors.onPrimary : colors.foreground }]}>{message.text}</Text> : null}
        <View style={styles.bubbleMeta}>
          <Text style={[styles.bubbleTime, { color: mine ? colors.onPrimary : colors.muted }]}>{message.time}</Text>
          {mine ? <Text style={[styles.read, { color: colors.onPrimary }]}>{message.readByPeer ? "✓✓" : "✓"}</Text> : null}
        </View>
      </View>
    </View>
  );
}

export default function ChatScreen() {
  const colors = useColors();
  const router = useRouter();
  const { userId, profile, e2eeStatus } = useAccount();
  const [draft, setDraft] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sendingImage, setSendingImage] = useState(false);
  const [imageCache, setImageCache] = useState<Record<string, string | null>>({});
  const [peerLastReadAt, setPeerLastReadAt] = useState<Date | null>(null);
  const lastReadRef = useRef<string | null>(null);

  const connectionsQuery = trpc.connections.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const connection = connectionsQuery.data?.[0] ?? null;
  const peerKey = connection?.peer?.identityPublicKey ?? null;
  const conversationsQuery = trpc.conversations.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const ensurePrivate = trpc.conversations.ensurePrivate.useMutation();
  const ensurePersonal = trpc.conversations.ensurePersonal.useMutation();

  const targetConversation = useMemo(() => {
    const list = conversationsQuery.data ?? [];
    if (connection) return list.find((c) => c.connectionId === connection.id) ?? null;
    return list.find((c) => c.kind === "personal") ?? null;
  }, [conversationsQuery.data, connection]);

  useEffect(() => {
    if (!conversationsQuery.data || targetConversation || ensurePrivate.isPending || ensurePersonal.isPending) return;
    if (connection) {
      ensurePrivate.mutate({ connectionId: connection.id }, { onSuccess: () => conversationsQuery.refetch() });
    } else {
      ensurePersonal.mutate(undefined, { onSuccess: () => conversationsQuery.refetch() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationsQuery.data, targetConversation, connection?.id]);

  const conversationId = targetConversation?.id;
  const realtimeOn = isRealtimeAvailable();
  const remoteQuery = trpc.chat.list.useQuery(
    { conversationId: conversationId ?? "" },
    { enabled: Boolean(conversationId), refetchInterval: realtimeOn ? 30000 : 4000, refetchOnWindowFocus: true },
  );
  const utils = trpc.useUtils();
  const sendMutation = trpc.chat.send.useMutation({ onSuccess: () => utils.chat.list.invalidate() });
  const sendImageMutation = trpc.chat.sendImage.useMutation({ onSuccess: () => utils.chat.list.invalidate() });
  const markRead = trpc.chat.markRead.useMutation();

  type RemoteRow = NonNullable<typeof remoteQuery.data>[number];
  const [liveExtras, setLiveExtras] = useState<RemoteRow[]>([]);
  const convergeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cryptoReady = e2eeStatus === "ready" && isUnlocked();
  const needsPeerKey = Boolean(connection) && !peerKey;
  const connId = connection?.id ?? null;
  const connPeer = connection ? peerKey : null;
  const subEnabled = Boolean(conversationId) && cryptoReady && realtimeOn;

  trpc.chat.onMessage.useSubscription(
    { conversationId: conversationId ?? "" },
    {
      enabled: subEnabled,
      onData: (message) => {
        const row = message as unknown as RemoteRow;
        setLiveExtras((current) => (current.some((item) => item.id === row.id) ? current : [...current, row]));
        if (convergeTimer.current) clearTimeout(convergeTimer.current);
        convergeTimer.current = setTimeout(() => void utils.chat.list.invalidate(), 5000);
      },
      onError: () => void utils.chat.list.invalidate(),
    },
  );

  trpc.chat.onRead.useSubscription(
    { conversationId: conversationId ?? "" },
    {
      enabled: subEnabled,
      onData: (event) => {
        if (event.userId !== userId) setPeerLastReadAt(new Date(event.lastReadAt));
      },
    },
  );

  const rows = useMemo(() => {
    const listed = remoteQuery.data ?? [];
    const listedIds = new Set(listed.map((row) => row.id));
    const fresh = liveExtras.filter((row) => !listedIds.has(row.id));
    return [...listed, ...fresh].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || String(a.id).localeCompare(String(b.id)),
    );
  }, [remoteQuery.data, liveExtras]);

  useEffect(() => {
    setLiveExtras((current) => {
      if (current.length === 0) return current;
      const listedIds = new Set((remoteQuery.data ?? []).map((row) => row.id));
      const pruned = current.filter((row) => !listedIds.has(row.id));
      return pruned.length === current.length ? current : pruned;
    });
  }, [remoteQuery.data]);

  useEffect(() => {
    const peerState = targetConversation?.readStates?.find((state) => state.userId !== userId);
    if (peerState?.lastReadAt) setPeerLastReadAt(new Date(peerState.lastReadAt));
  }, [targetConversation, userId]);

  useEffect(() => {
    const latest = rows[rows.length - 1];
    if (conversationId && latest && lastReadRef.current !== latest.id) {
      lastReadRef.current = latest.id as string;
      markRead.mutate({ conversationId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, conversationId]);

  useEffect(() => {
    const pending = rows.filter((row) => row.attachment && row.attachment.url && imageCache[row.id] === undefined);
    if (pending.length === 0 || !cryptoReady) return;
    let cancelled = false;
    void (async () => {
      for (const row of pending) {
        const attachment = row.attachment;
        if (!attachment?.url) continue;
        try {
          const response = await fetch(attachment.url);
          const buffer = await response.arrayBuffer();
          const plaintext = decryptMedia(connId, connPeer, new Uint8Array(buffer), attachment.wrappedDek);
          const uri = `data:${attachment.mimeType};base64,${bytesToBase64(plaintext)}`;
          if (!cancelled) setImageCache((current) => ({ ...current, [row.id]: uri }));
        } catch {
          if (!cancelled) setImageCache((current) => ({ ...current, [row.id]: null }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cryptoReady, connId, connPeer]);

  const messages = useMemo<DecryptedMessage[]>(() => {
    return rows.map((row) => {
      const time = new Date(row.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const fromMe = row.senderId === userId;
      const readByPeer = Boolean(fromMe && peerLastReadAt && new Date(row.createdAt).getTime() <= peerLastReadAt.getTime());
      const base = { id: String(row.id), fromMe, time, readByPeer };
      if (!cryptoReady) return { ...base, text: "Locked — restore your keys to read this.", locked: true, imageUri: null, imagePending: false };
      let text: string | null = null;
      let locked = false;
      if (row.body) {
        try {
          text = decryptText(connId, connPeer, "chat", row.body);
        } catch (error) {
          if (error instanceof HamiCryptoError) {
            text = "Couldn't decrypt this message.";
            locked = true;
          } else throw error;
        }
      } else if (!row.attachment) {
        text = "";
      }
      const imageUri = row.attachment ? (imageCache[row.id] ?? null) : null;
      const imagePending = Boolean(row.attachment && imageCache[row.id] === undefined);
      if (row.attachment && imageCache[row.id] === null && !imagePending) {
        return { ...base, text: text ?? "Couldn't decrypt this photo.", locked: true, imageUri: null, imagePending: false };
      }
      return { ...base, text, locked, imageUri, imagePending };
    });
  }, [rows, cryptoReady, connId, connPeer, userId, imageCache, peerLastReadAt]);

  const filteredMessages = useMemo(
    () => (query.trim() ? messages.filter((message) => (message.text ?? "").toLowerCase().includes(query.toLowerCase())) : messages),
    [messages, query],
  );

  const partnerName = connection?.peer ? connection.peer.displayName || "Your person" : "Just you";
  const canSend = cryptoReady && !needsPeerKey && Boolean(conversationId);

  const send = async () => {
    const body = draft.trim();
    if (!body || !conversationId || !canSend) return;
    setDraft("");
    try {
      const envelope = encryptText(connId, connPeer, "chat", body);
      await sendMutation.mutateAsync({ conversationId, body: envelope });
    } catch {
      setDraft(body);
      Alert.alert("Message not sent", "Please check your connection and try again.");
    }
  };

  const pickImage = async () => {
    if (!conversationId || !canSend) return;
    const picked = await pickImageFile({ base64: true });
    if (!picked?.base64) return;
    let validated: { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" };
    try {
      validated = decodeAndValidateImage(picked.base64, 10_000_000, "image");
    } catch (error) {
      Alert.alert("Image not sent", error instanceof Error ? error.message : "That file could not be read.");
      return;
    }
    const { bytes, mimeType: sniffed } = validated;
    const asset = { width: picked.width, height: picked.height };
    setSendingImage(true);
    try {
      const encrypted = encryptMedia(connId, connPeer, bytes);
      await sendImageMutation.mutateAsync({
        conversationId,
        base64: bytesToBase64(encrypted.ciphertext),
        mimeType: sniffed,
        byteSize: encrypted.ciphertext.byteLength,
        wrappedDek: encrypted.wrappedDek,
        width: asset.width,
        height: asset.height,
        body: draft.trim() ? encryptText(connId, connPeer, "chat", draft.trim()) : null,
      });
      setDraft("");
    } catch {
      Alert.alert("Image not sent", "Please try again when you have a stable connection.");
    } finally {
      setSendingImage(false);
    }
  };

  return <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={8}><View style={styles.headerRow}><ScreenTitle eyebrow="PRIVATE CONVERSATION" title="Chat" subtitle="Just the two of you" /><View style={styles.headerActions}><IconButton name="magnifyingglass" accessibilityLabel="Search messages" onPress={() => setSearchOpen((value) => !value)} /><IconButton name="ellipsis" accessibilityLabel="Chat options" onPress={() => {}} /></View></View><View style={[styles.personBar, { borderColor: colors.border, backgroundColor: colors.surface }]}><Avatar initials={initialsFor(connection?.peer ? connection.peer.displayName || "SP" : profile?.displayName || "YO", "YO")} size={42} online /><View style={styles.personCopy}><Text style={[styles.personName, { color: colors.foreground }]}>{partnerName}</Text><Text style={[styles.personStatus, { color: colors.success }]}>{!cryptoReady ? "Locked on this device" : needsPeerKey ? "Waiting for your partner" : "End-to-end encrypted"}</Text></View><View style={[styles.privatePill, { backgroundColor: colors.soft }]}><Text style={[styles.privateText, { color: colors.foreground }]}>Private</Text></View></View>{!cryptoReady ? <Pressable onPress={() => router.push("/restore-keys")} style={[styles.lockedBanner, { backgroundColor: colors.peach, borderColor: colors.warning }]}><Text style={[styles.lockedText, { color: colors.foreground }]}>Unlock with your recovery phrase to read and send messages.</Text></Pressable> : null}{needsPeerKey && cryptoReady ? <View style={[styles.lockedBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={[styles.lockedText, { color: colors.muted }]}>Your partner is still setting up encryption. You can chat once they finish.</Text></View> : null}{searchOpen ? <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}><IconButton name="magnifyingglass" accessibilityLabel="Search" /><TextInput value={query} onChangeText={setQuery} placeholder="Search this conversation" placeholderTextColor={colors.muted} style={[styles.searchInput, { color: colors.foreground }]} autoFocus /></View> : null}<FlatList data={filteredMessages} keyExtractor={(item) => item.id} renderItem={({ item }) => <Bubble message={item} />} contentContainerStyle={styles.messageList} showsVerticalScrollIndicator={false} ListHeaderComponent={<View style={styles.dateDivider}><View style={[styles.divider, { backgroundColor: colors.border }]} /><Text style={[styles.dateLabel, { color: colors.muted }]}>TODAY</Text><View style={[styles.divider, { backgroundColor: colors.border }]} /></View>} ListEmptyComponent={<EmptyState glyph="✉" title="No messages yet" body="Send a note or share a photo to start your private conversation." />} /><View style={styles.composerRow}><IconButton name="plus" accessibilityLabel="Share an image" onPress={pickImage} /><TextInput value={draft} onChangeText={setDraft} placeholder={sendingImage ? "Sending image…" : "Write something..."} placeholderTextColor={colors.muted} style={[styles.composerInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]} onSubmitEditing={send} returnKeyType="send" editable={!sendingImage && canSend} /><Pressable onPress={send} accessibilityRole="button" accessibilityLabel="Send message" style={({ pressed }) => [styles.sendButton, { backgroundColor: draft.trim() && !sendMutation.isPending && canSend ? colors.primary : colors.border }, pressed && styles.pressed]}><Text style={[styles.sendGlyph, { color: draft.trim() && !sendMutation.isPending && canSend ? colors.onPrimary : colors.muted }]}>↑</Text></Pressable></View></KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  headerActions: { flexDirection: "row", gap: 8, paddingTop: 5 },
  personBar: { borderWidth: 1, borderRadius: 19, padding: 11, flexDirection: "row", alignItems: "center", marginBottom: 10 },
  personCopy: { marginLeft: 10, flex: 1 },
  personName: { fontSize: 14, lineHeight: 19, fontWeight: "800" },
  personStatus: { fontSize: 12, lineHeight: 16, marginTop: 3, fontWeight: "700" },
  privatePill: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.full },
  privateText: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  searchBar: { minHeight: tap.control, borderRadius: 17, borderWidth: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, paddingVertical: 3, marginBottom: 8 },
  searchInput: { flex: 1, fontSize: 15, lineHeight: 20, paddingHorizontal: 10 },
  messageList: { paddingVertical: 15, paddingBottom: 18 },
  dateDivider: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 13 },
  divider: { flex: 1, height: 1 },
  dateLabel: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.2 },
  bubbleRow: { flexDirection: "row", alignItems: "flex-end", marginBottom: 13, gap: 8 },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubble: { maxWidth: "78%", borderRadius: 19, paddingHorizontal: 14, paddingVertical: 11 },
  bubbleText: { fontSize: 15, lineHeight: 21 },
  bubbleMeta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 5, marginTop: 6 },
  bubbleTime: { fontSize: 11, lineHeight: 15 },
  read: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  messageImage: { width: 200, height: 150, maxWidth: "100%", borderRadius: 13, marginBottom: 6 },
  composerRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, paddingBottom: 7 },
  composerInput: { flex: 1, minHeight: 48, borderRadius: 17, borderWidth: 1, paddingHorizontal: 14, fontSize: 15, lineHeight: 20 },
  sendButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  sendGlyph: { fontSize: 21, fontWeight: "800", marginTop: -3 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  lockedBanner: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  lockedText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
});
