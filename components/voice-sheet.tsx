import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { showAlert } from "@/lib/alert";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";

import { BottomSheet, PrimaryButton, SheetHeader } from "@/components/hami-primitives";
import { useColors } from "@/hooks/use-colors";
import { readMediaBytes } from "@/lib/media-picker";
import { encryptMedia } from "@/lib/hami-crypto";
import { radius, spacing } from "@/lib/design-tokens";
import { trpc } from "@/lib/trpc";
import { formatDuration } from "@/components/video-bubble";

export const MAX_VOICE_MS = 5 * 60 * 1000;
const MAX_VOICE_BYTES = 25_000_000;

function mimeForUri(uri: string): "audio/x-m4a" | "audio/mp4" | "audio/webm" | "audio/aac" | "audio/mpeg" {
  const lower = uri.split("?")[0]?.toLowerCase() ?? "";
  if (lower.endsWith(".webm")) return "audio/webm";
  if (lower.endsWith(".mp3") || lower.endsWith(".mpeg")) return "audio/mpeg";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".mp4")) return "audio/mp4";
  return "audio/x-m4a";
}

function PreviewPlayer({ uri, durationMs }: { uri: string; durationMs: number }) {
  const colors = useColors();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const total = status.duration || durationMs / 1000;
  const progress = total > 0 ? Math.min(1, status.currentTime / total) : 0;
  useEffect(() => {
    return () => {
      try {
        player.pause();
      } catch {
        // Already released.
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={status.playing ? "Pause preview" : "Play preview"}
      onPress={() => {
        try {
          if (status.playing) player.pause();
          else player.play();
        } catch {
          // Preview unavailable.
        }
      }}
      style={[styles.previewRow, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
    >
      <Text style={[styles.previewGlyph, { color: colors.primary }]}>{status.playing ? "❚❚" : "▶"}</Text>
      <View style={[styles.previewTrack, { backgroundColor: colors.border }]}>
        <View style={[styles.previewFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary }]} />
      </View>
      <Text style={[styles.previewTime, { color: colors.muted }]}>{formatDuration(durationMs)}</Text>
    </Pressable>
  );
}

/**
 * Voice recorder sheet: permission → record (5-minute cap, live timer) →
 * listen-back preview → send encrypted, or cancel / re-record. Mounted only
 * while open so the recorder lifecycle stays clean.
 */
export function VoiceSheet({
  conversationId,
  connId,
  peerKey,
  onClose,
  onSent,
}: {
  conversationId: string;
  connId: string | null;
  peerKey: string | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const colors = useColors();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [phase, setPhase] = useState<"starting" | "recording" | "preview" | "sending">("starting");
  const [recordingUri, setRecordingUri] = useState<string | null>(null);
  const [recordingMs, setRecordingMs] = useState(0);
  const issueMutation = trpc.chat.issueMediaUploadUrl.useMutation();
  const attachMutation = trpc.chat.attachMedia.useMutation();

  useEffect(() => {
    let live = true;
    void (async () => {
      const permission = await requestRecordingPermissionsAsync().catch(() => null);
      if (!permission?.granted) {
        if (live) {
          showAlert("Microphone needed", "Allow microphone access to record a voice message.");
          onClose();
        }
        return;
      }
      try {
        await recorder.prepareToRecordAsync();
        recorder.record();
        if (live) setPhase("recording");
      } catch {
        if (live) {
          showAlert("Couldn't start recording", "Please try again.");
          onClose();
        }
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase === "recording" && recorderState.durationMillis >= MAX_VOICE_MS) {
      void stopRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorderState.durationMillis, phase]);

  const stopRecording = async () => {
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error("no uri");
      setRecordingUri(uri);
      setRecordingMs(recorderState.durationMillis);
      setPhase("preview");
    } catch {
      showAlert("Couldn't stop recording", "Please try again.");
    }
  };

  const rerecord = async () => {
    setRecordingUri(null);
    setPhase("recording");
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      showAlert("Couldn't start recording", "Please try again.");
      onClose();
    }
  };

  const send = async () => {
    if (!recordingUri || phase === "sending") return;
    setPhase("sending");
    try {
      const bytes = await readMediaBytes(recordingUri);
      if (bytes.byteLength > MAX_VOICE_BYTES) {
        showAlert("Voice message too big", "Voice messages must be 25 MB or smaller. Try a shorter recording.");
        setPhase("preview");
        return;
      }
      const mimeType = mimeForUri(recordingUri);
      const encrypted = encryptMedia(connId, peerKey, bytes);
      const issued = await issueMutation.mutateAsync({ conversationId, mimeType, byteSize: encrypted.ciphertext.byteLength });
      const put = await fetch(issued.url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: encrypted.ciphertext as unknown as BodyInit });
      if (!put.ok) throw new Error("upload failed");
      await attachMutation.mutateAsync({
        conversationId,
        storageKey: issued.key,
        mimeType,
        wrappedDek: encrypted.wrappedDek,
        durationMs: recordingMs || undefined,
      });
      onSent();
      onClose();
    } catch {
      showAlert("Voice message not sent", "Please try again when you have a stable connection.");
      setPhase("preview");
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <BottomSheet>
        <SheetHeader eyebrow="VOICE MESSAGE" title="Record" onClose={onClose} />
        {phase === "starting" ? <Text style={[styles.status, { color: colors.muted }]}>Starting the microphone…</Text> : null}
        {phase === "recording" ? (
          <View style={styles.center}>
            <View style={[styles.dot, { backgroundColor: colors.error }]} />
            <Text style={[styles.timer, { color: colors.foreground }]}>{formatDuration(recorderState.durationMillis)} / 5:00</Text>
            <Text style={[styles.hint, { color: colors.muted }]}>Up to 5 minutes. Tap stop when you&apos;re done.</Text>
            <View style={styles.row}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel recording" onPress={onClose} style={[styles.roundButton, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={[styles.roundGlyph, { color: colors.error }]}>✕</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Stop recording" onPress={stopRecording} style={[styles.roundButton, { backgroundColor: colors.primary }]}>
                <Text style={[styles.roundGlyph, { color: colors.onPrimary }]}>■</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {phase !== "recording" && phase !== "starting" && recordingUri ? (
          <View>
            <PreviewPlayer uri={recordingUri} durationMs={recordingMs} />
            <View style={styles.row}>
              <Pressable accessibilityRole="button" accessibilityLabel="Re-record" onPress={rerecord} style={[styles.roundButton, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={[styles.roundGlyph, { color: colors.foreground }]}>↺</Text>
              </Pressable>
            </View>
            <PrimaryButton label={phase === "sending" ? "Sending…" : "Send voice message"} icon="paperplane.fill" onPress={send} />
          </View>
        ) : null}
      </BottomSheet>
    </Modal>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 14, lineHeight: 20, textAlign: "center", paddingVertical: spacing.xl },
  center: { alignItems: "center", paddingVertical: spacing.lg },
  dot: { width: 12, height: 12, borderRadius: 6, marginBottom: spacing.md },
  timer: { fontSize: 30, lineHeight: 36, fontWeight: "800", fontVariant: ["tabular-nums"] },
  hint: { fontSize: 12, lineHeight: 16, marginTop: spacing.sm },
  row: { flexDirection: "row", gap: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.lg, justifyContent: "center" },
  roundButton: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  roundGlyph: { fontSize: 22, fontWeight: "800" },
  previewRow: { flexDirection: "row", alignItems: "center", borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  previewGlyph: { fontSize: 22 },
  previewTrack: { flex: 1, height: 4, borderRadius: 2, marginHorizontal: spacing.md, overflow: "hidden" },
  previewFill: { height: "100%", borderRadius: 2 },
  previewTime: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
});