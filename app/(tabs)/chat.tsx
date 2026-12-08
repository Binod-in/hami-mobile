import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { showAlert } from "@/lib/alert";
import { useRouter } from "expo-router";

import { VideoBubble, type VideoSource } from "@/components/video-bubble";
import { VoiceBubble } from "@/components/voice-bubble";
import { VoiceSheet } from "@/components/voice-sheet";

import { ScreenContainer } from "@/components/screen-container";
import { Avatar, BottomSheet, EmptyState, IconButton, ScreenTitle, SheetHeader } from "@/components/hami-primitives";
import { EmojiPicker, QUICK_REACTIONS } from "@/components/emoji-picker";
import { useColors } from "@/hooks/use-colors";
import { plum, radius, tap } from "@/lib/design-tokens";
import { useAccount } from "@/lib/account-context";
import {
  decryptMedia,
  decryptText,
  encryptMedia,
  encryptText,
  HamiCryptoError,
  isUnlocked,
} from "@/lib/hami-crypto";
import { pickMediaFile, readMediaBytes, validateMediaBytes } from "@/lib/media-picker";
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
  pending?: boolean;
  mimeType: string | null;
  durationMs: number | null;
  video: VideoSource | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  kind: string;
};

function Bubble({ message, connId, peerKey, peerInitials, onLongPress }: { message: DecryptedMessage; connId: string | null; peerKey: string | null; peerInitials: string; onLongPress: () => void }) {
  const colors = useColors();
  const mine = message.fromMe;
  const isVideo = (message.mimeType ?? "").startsWith("video/");
  const isVoice = (message.mimeType ?? "").startsWith("audio/");
  const status = message.pending ? "···" : message.readByPeer ? "✓✓" : "✓";
  return (
    <View style={[styles.bubbleRow, mine && styles.bubbleRowMe]}>
      {!mine ? <Avatar initials={peerInitials} size={30} online /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={mine ? "Your message" : "Their message"}
        onLongPress={message.pending ? undefined : onLongPress}
        delayLongPress={450}
        style={[styles.bubble, mine ? { backgroundColor: colors.primary } : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
      >
        {message.imagePending ? <Text style={[styles.bubbleText, { color: mine ? colors.onPrimary : colors.muted }]}>{message.pending ? (isVideo ? "Sending video…" : isVoice ? "Sending voice…" : "Sending photo…") : "Decrypting photo…"}</Text> : null}
        {!isVideo && !isVoice && message.imageUri ? <Image source={{ uri: message.imageUri }} style={styles.messageImage} resizeMode="cover" /> : null}
        {isVideo && !message.pending ? <VideoBubble cacheId={message.id} durationMs={message.durationMs} source={message.video} connId={connId} peerKey={peerKey} /> : null}
        {isVoice && !message.pending ? <VoiceBubble cacheId={message.id} durationMs={message.durationMs} source={message.video} connId={connId} peerKey={peerKey} mine={mine} /> : null}
        {message.text ? <Text style={[styles.bubbleText, { color: mine ? colors.onPrimary : colors.foreground }]}>{message.text}</Text> : null}
        {message.reactions.length > 0 ? (
          <View style={styles.reactionRow}>
            {message.reactions.map((reaction) => (
              <View key={reaction.emoji} style={[styles.reactionChip, mine ? { backgroundColor: "rgba(255,255,255,0.22)" } : { backgroundColor: colors.soft, borderColor: reaction.mine ? colors.primary : colors.border, borderWidth: 1 }]}>
                <Text style={styles.reactionGlyph}>{reaction.emoji}</Text>
                {reaction.count > 1 ? <Text style={[styles.reactionCount, { color: mine ? colors.onPrimary : colors.muted }]}>{reaction.count}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.bubbleMeta}>
          <Text style={[styles.bubbleTime, { color: mine ? colors.onPrimary : colors.muted }]}>{message.time}</Text>
          {mine ? <Text style={[styles.read, { color: colors.onPrimary }]}>{status}</Text> : null}
        </View>
      </Pressable>
    </View>
  );
}

function EventBubble({ message }: { message: DecryptedMessage }) {
  const glyph = (message.text ?? "").toLowerCase().includes("birthday") ? "🎂" : "♥";
  return (
    <View style={styles.eventRow}>
      <View style={[styles.eventCard, { backgroundColor: plum.bg }]}>
        <Text style={styles.eventGlyph}>{glyph}</Text>
        <Text style={[styles.eventText, { color: plum.text }]}>{message.text}</Text>
        <Text style={[styles.eventTime, { color: plum.faint }]}>{message.time}</Text>
      </View>
    </View>
  );
}

function MessageRow({ message, seenLabel, connId, peerKey, peerInitials, onLongPress }: { message: DecryptedMessage; seenLabel: string | null; connId: string | null; peerKey: string | null; peerInitials: string; onLongPress: () => void }) {
  const colors = useColors();
  if (message.kind === "event") {
    return (
      <View>
        <EventBubble message={message} />
        {seenLabel ? <Text style={[styles.seenLabel, { color: colors.muted }]}>{seenLabel}</Text> : null}
      </View>
    );
  }
  return (
    <View>
      <Bubble message={message} connId={connId} peerKey={peerKey} peerInitials={peerInitials} onLongPress={onLongPress} />
      {seenLabel ? <Text style={[styles.seenLabel, { color: colors.muted }]}>{seenLabel}</Text> : null}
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
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [reactionTarget, setReactionTarget] = useState<DecryptedMessage | null>(null);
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
  const reactMutation = trpc.chat.react.useMutation({ onSuccess: () => utils.chat.list.invalidate() });
  const unreactMutation = trpc.chat.unreact.useMutation({ onSuccess: () => utils.chat.list.invalidate() });
  const issueMediaMutation = trpc.chat.issueMediaUploadUrl.useMutation();
  const attachMediaMutation = trpc.chat.attachMedia.useMutation({ onSuccess: () => utils.chat.list.invalidate() });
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

  trpc.chat.onReaction.useSubscription(
    { conversationId: conversationId ?? "" },
    {
      enabled: subEnabled,
      onData: () => {
        void utils.chat.list.invalidate();
      },
      onError: () => void utils.chat.list.invalidate(),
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
    const pending = rows.filter((row) => row.attachment && row.attachment.url && !row.attachment.mimeType.startsWith("video/") && imageCache[row.id] === undefined);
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
      const grouped = new Map<string, { emoji: string; count: number; mine: boolean }>();
      for (const reaction of row.reactions ?? []) {
        try {
          const emoji = decryptText(connId, connPeer, "chat", reaction.emojiCipher);
          const entry = grouped.get(emoji) ?? { emoji, count: 0, mine: false };
          entry.count += 1;
          if (reaction.userId === userId) entry.mine = true;
          grouped.set(emoji, entry);
        } catch {
          // Skip undecryptable reactions without breaking the message.
        }
      }
      const base = {
        id: String(row.id),
        fromMe,
        time,
        readByPeer,
        mimeType: (row.attachment?.mimeType ?? null) as string | null,
        durationMs: (row.attachment?.durationMs ?? null) as number | null,
        video: row.attachment?.url ? { url: row.attachment.url, wrappedDek: row.attachment.wrappedDek, mimeType: row.attachment.mimeType } : null,
        reactions: [...grouped.values()],
        kind: row.kind ?? "text",
      };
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
      const rowIsMedia = (row.attachment?.mimeType ?? "").startsWith("video/") || (row.attachment?.mimeType ?? "").startsWith("audio/");
      const imagePending = Boolean(row.attachment && !rowIsMedia && imageCache[row.id] === undefined);
      if (row.attachment && !rowIsMedia && imageCache[row.id] === null && !imagePending) {
        return { ...base, text: text ?? "Couldn't decrypt this photo.", locked: true, imageUri: null, imagePending: false };
      }
      return { ...base, text, locked, imageUri: rowIsMedia ? null : imageUri, imagePending };
    });
  }, [rows, cryptoReady, connId, connPeer, userId, imageCache, peerLastReadAt]);

  const [pending, setPending] = useState<DecryptedMessage[]>([]);
  const listRef = useRef<FlatList<DecryptedMessage> | null>(null);
  const stickToBottom = useRef(true);
  const firstLayout = useRef(true);

  const allMessages = useMemo(() => [...messages, ...pending], [messages, pending]);

  const filteredMessages = useMemo(
    () => (query.trim() ? allMessages.filter((message) => (message.text ?? "").toLowerCase().includes(query.toLowerCase())) : allMessages),
    [allMessages, query],
  );

  const lastReadMessageId = useMemo(() => {
    const mine = filteredMessages.filter((message) => message.fromMe && message.readByPeer && !message.pending);
    return mine.length > 0 ? mine[mine.length - 1]!.id : null;
  }, [filteredMessages]);

  const seenLabel = useMemo(() => {
    if (!lastReadMessageId || !peerLastReadAt) return null;
    return `Seen ${peerLastReadAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }, [lastReadMessageId, peerLastReadAt]);

  const scrollToNewest = (animated: boolean) => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated }));
  };

  const partnerName = connection?.peer ? connection.peer.displayName || "Your person" : "Just you";
  const canSend = cryptoReady && !needsPeerKey && Boolean(conversationId);

  const send = async () => {
    const body = draft.trim();
    if (!body || !conversationId || !canSend) return;
    const tempId = `temp-${Date.now()}`;
    const temp: DecryptedMessage = {
      id: tempId,
      fromMe: true,
      time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      text: body,
      locked: false,
      imageUri: null,
      imagePending: false,
      readByPeer: false,
      pending: true,
      mimeType: null,
      durationMs: null,
      video: null,
      reactions: [],
      kind: "text",
    };
    setDraft("");
    setPending((current) => [...current, temp]);
    stickToBottom.current = true;
    scrollToNewest(true);
    try {
      const envelope = encryptText(connId, connPeer, "chat", body);
      await sendMutation.mutateAsync({ conversationId, body: envelope });
      await utils.chat.list.invalidate();
    } catch {
      setDraft(body);
      showAlert("Message not sent", "Please check your connection and try again.");
    } finally {
      setPending((current) => current.filter((message) => message.id !== tempId));
    }
  };

  const toggleReaction = async (message: DecryptedMessage, emoji: string) => {
    if (!cryptoReady) {
      showAlert("Keys locked", "Unlock with your recovery phrase before reacting.");
      return;
    }
    if (!canSend) {
      showAlert("Not ready yet", "Wait for your partner's encryption setup before reacting.");
      return;
    }
    try {
      const mine = message.reactions.find((reaction) => reaction.mine)?.emoji;
      if (mine === emoji) {
        await unreactMutation.mutateAsync({ messageId: message.id });
      } else {
        await reactMutation.mutateAsync({ messageId: message.id, emoji: encryptText(connId, connPeer, "chat", emoji) });
      }
    } catch {
      showAlert("Reaction not saved", "Please check your connection and try again.");
    }
    setReactionTarget(null);
  };

  const pickImage = async () => {
    if (!conversationId || !canSend) return;
    if (!connection) {
      showAlert("Connect to share media", "Photos and videos can only be shared with your connected partner. Text notes to yourself still work.");
      return;
    }
    const picked = await pickMediaFile();
    if (!picked) return;
    let validated: { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime" | "video/webm" };
    try {
      validated = validateMediaBytes(await readMediaBytes(picked.uri), picked.mediaType === "video" ? "video" : "photo");
    } catch (error) {
      showAlert("Media not sent", error instanceof Error ? error.message : "That file could not be read.");
      return;
    }
    const { bytes, mimeType: sniffed } = validated;
    const isVideo = sniffed.startsWith("video/");
    const asset = { width: picked.width, height: picked.height };
    const caption = draft.trim();
    const tempId = `temp-${Date.now()}`;
    setPending((current) => [...current, {
      id: tempId,
      fromMe: true,
      time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      text: caption || null,
      locked: false,
      imageUri: isVideo ? null : picked.uri,
      imagePending: isVideo,
      readByPeer: false,
      pending: true,
      mimeType: sniffed,
      durationMs: picked.durationMs,
      video: null,
      reactions: [],
      kind: "text",
    }]);
    stickToBottom.current = true;
    scrollToNewest(true);
    setSendingImage(true);
    try {
      const encrypted = encryptMedia(connId, connPeer, bytes);
      if (!isVideo) {
        await sendImageMutation.mutateAsync({
          conversationId,
          base64: bytesToBase64(encrypted.ciphertext),
          mimeType: sniffed as "image/jpeg" | "image/png" | "image/webp",
          byteSize: encrypted.ciphertext.byteLength,
          wrappedDek: encrypted.wrappedDek,
          width: asset.width,
          height: asset.height,
          body: caption ? encryptText(connId, connPeer, "chat", caption) : null,
        });
      } else {
        const issued = await issueMediaMutation.mutateAsync({
          conversationId,
          mimeType: sniffed as "video/mp4" | "video/quicktime" | "video/webm",
          byteSize: encrypted.ciphertext.byteLength,
        });
        const put = await fetch(issued.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: encrypted.ciphertext as unknown as BodyInit });
        if (!put.ok) throw new Error("upload failed");
        await attachMediaMutation.mutateAsync({
          conversationId,
          storageKey: issued.key,
          mimeType: sniffed as "video/mp4" | "video/quicktime" | "video/webm",
          wrappedDek: encrypted.wrappedDek,
          width: asset.width || undefined,
          height: asset.height || undefined,
          durationMs: picked.durationMs ?? undefined,
          body: caption ? encryptText(connId, connPeer, "chat", caption) : null,
        });
      }
      setDraft("");
      await utils.chat.list.invalidate();
    } catch {
      showAlert(isVideo ? "Video not sent" : "Image not sent", "Please try again when you have a stable connection.");
    } finally {
      setPending((current) => current.filter((message) => message.id !== tempId));
      setSendingImage(false);
    }
  };

  return <ScreenContainer className="px-5 pt-4" edges={["top", "left", "right"]}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={8}><View style={styles.headerRow}><ScreenTitle eyebrow="PRIVATE CONVERSATION" title="Chat" subtitle="Just the two of you" /><View style={styles.headerActions}><IconButton name="magnifyingglass" accessibilityLabel="Search messages" onPress={() => setSearchOpen((value) => !value)} /><IconButton name="ellipsis" accessibilityLabel="Chat options" onPress={() => {}} /></View></View><View style={[styles.personBar, { borderColor: colors.border, backgroundColor: colors.surface }]}><Avatar initials={initialsFor(connection?.peer ? connection.peer.displayName || "SP" : profile?.displayName || "YO", "YO")} size={42} online /><View style={styles.personCopy}><Text style={[styles.personName, { color: colors.foreground }]}>{partnerName}</Text><Text style={[styles.personStatus, { color: colors.success }]}>{!cryptoReady ? "Locked on this device" : needsPeerKey ? "Waiting for your partner" : "End-to-end encrypted"}</Text></View><View style={[styles.privatePill, { backgroundColor: colors.soft }]}><Text style={[styles.privateText, { color: colors.foreground }]}>Private</Text></View></View>{!cryptoReady ? <Pressable onPress={() => router.push("/restore-keys")} style={[styles.lockedBanner, { backgroundColor: colors.peach, borderColor: colors.warning }]}><Text style={[styles.lockedText, { color: colors.foreground }]}>Unlock with your recovery phrase to read and send messages.</Text></Pressable> : null}{needsPeerKey && cryptoReady ? <View style={[styles.lockedBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={[styles.lockedText, { color: colors.muted }]}>Your partner is still setting up encryption. You can chat once they finish.</Text></View> : null}{searchOpen ? <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}><IconButton name="magnifyingglass" accessibilityLabel="Search" /><TextInput value={query} onChangeText={setQuery} placeholder="Search this conversation" placeholderTextColor={colors.muted} style={[styles.searchInput, { color: colors.foreground }]} autoFocus /></View> : null}<FlatList ref={listRef} data={filteredMessages} keyExtractor={(item) => item.id} renderItem={({ item }) => <MessageRow message={item} seenLabel={item.id === lastReadMessageId ? seenLabel : null} connId={connId} peerKey={connPeer} peerInitials={initialsFor(connection?.peer?.displayName, "SP")} onLongPress={() => setReactionTarget(item)} />} contentContainerStyle={styles.messageList} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" onScroll={({ nativeEvent }) => { const distance = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - nativeEvent.contentOffset.y; stickToBottom.current = distance < 120; }} scrollEventThrottle={200} onContentSizeChange={() => { if (firstLayout.current) { firstLayout.current = false; scrollToNewest(false); } else if (stickToBottom.current && !query.trim()) scrollToNewest(true); }} ListHeaderComponent={<View style={styles.dateDivider}><View style={[styles.divider, { backgroundColor: colors.border }]} /><Text style={[styles.dateLabel, { color: colors.muted }]}>TODAY</Text><View style={[styles.divider, { backgroundColor: colors.border }]} /></View>} ListEmptyComponent={<EmptyState glyph="✉" title="No messages yet" body="Send a note or share a photo or video to start your private conversation." />} /><View style={styles.composerRow}><IconButton name="plus" accessibilityLabel="Share a photo or video" onPress={pickImage} /><IconButton name="face.smiling" accessibilityLabel="Add emoji" onPress={() => setEmojiOpen(true)} /><TextInput value={draft} onChangeText={setDraft} placeholder={sendingImage ? "Sending media…" : "Write something..."} placeholderTextColor={colors.muted} style={[styles.composerInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.foreground }]} onSubmitEditing={send} returnKeyType="send" submitBehavior="submit" blurOnSubmit={false} multiline editable={!sendingImage && canSend} />{draft.trim() ? <Pressable onPress={send} accessibilityRole="button" accessibilityLabel="Send message" style={({ pressed }) => [styles.sendButton, { backgroundColor: !sendMutation.isPending && canSend ? colors.primary : colors.border }, pressed && styles.pressed]}><Text style={[styles.sendGlyph, { color: !sendMutation.isPending && canSend ? colors.onPrimary : colors.muted }]}>↑</Text></Pressable> : <IconButton name="mic.fill" accessibilityLabel="Record voice message" tone="primary" onPress={() => { if (!connection) { showAlert("Connect to send voice", "Voice messages can only be shared with your connected partner."); return; } if (!canSend) return; setVoiceOpen(true); }} />}</View></KeyboardAvoidingView><EmojiPicker visible={emojiOpen} onClose={() => setEmojiOpen(false)} onPick={(emoji) => setDraft((current) => `${current}${emoji}`)} />{voiceOpen && conversationId ? <VoiceSheet conversationId={conversationId} connId={connId} peerKey={connPeer} onClose={() => setVoiceOpen(false)} onSent={() => { stickToBottom.current = true; scrollToNewest(true); void utils.chat.list.invalidate(); }} /> : null}<Modal visible={Boolean(reactionTarget)} transparent animationType="slide" onRequestClose={() => setReactionTarget(null)}><BottomSheet><SheetHeader eyebrow="REACT" title="Choose a reaction" onClose={() => setReactionTarget(null)} /><View style={styles.quickRow}>{QUICK_REACTIONS.map((emoji) => { const mine = reactionTarget?.reactions.find((reaction) => reaction.mine)?.emoji === emoji; return <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`React ${emoji}`} onPress={() => { if (reactionTarget) void toggleReaction(reactionTarget, emoji); }} style={[styles.quickCell, { backgroundColor: mine ? colors.soft : colors.surface, borderColor: mine ? colors.primary : colors.border, borderWidth: 1 }]}><Text style={styles.quickGlyph}>{emoji}</Text></Pressable>; })}</View><Text style={[styles.quickHint, { color: colors.muted }]}>Tap your current reaction again to remove it.</Text></BottomSheet></Modal></ScreenContainer>;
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
  bubble: { maxWidth: "78%", flexShrink: 1, borderRadius: 19, paddingHorizontal: 14, paddingVertical: 11 },
  bubbleText: { fontSize: 15, lineHeight: 21 },
  bubbleMeta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 5, marginTop: 6 },
  bubbleTime: { fontSize: 11, lineHeight: 15 },
  read: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  seenLabel: { textAlign: "right", fontSize: 11, lineHeight: 15, marginTop: -8, marginBottom: 10, paddingRight: 4 },
  reactionRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  reactionChip: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, gap: 4 },
  reactionGlyph: { fontSize: 15 },
  reactionCount: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  quickRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 },
  quickCell: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  quickGlyph: { fontSize: 28 },
  quickHint: { textAlign: "center", fontSize: 12, lineHeight: 16, marginTop: 4 },
  eventRow: { alignItems: "center", marginBottom: 13 },
  eventCard: { borderRadius: 19, paddingHorizontal: 18, paddingVertical: 14, alignItems: "center", maxWidth: "88%" },
  eventGlyph: { fontSize: 30, marginBottom: 8 },
  eventText: { fontSize: 15, lineHeight: 21, fontWeight: "700", textAlign: "center" },
  eventTime: { fontSize: 11, lineHeight: 15, marginTop: 6 },
  messageImage: { width: 200, height: 150, maxWidth: "100%", borderRadius: 13, marginBottom: 6 },
  composerRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, paddingBottom: 7 },
  composerInput: { flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 17, borderWidth: 1, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 13, fontSize: 15, lineHeight: 20 },
  sendButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  sendGlyph: { fontSize: 21, fontWeight: "800", marginTop: -3 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  lockedBanner: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  lockedText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
});