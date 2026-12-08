import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";

import { decryptMedia } from "@/lib/hami-crypto";
import { useColors } from "@/hooks/use-colors";
import { formatDuration } from "@/components/video-bubble";

export type VoiceSource = { url: string; wrappedDek: string; mimeType: string };

function clock(totalSeconds: number): string {
  const capped = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(capped / 60)}:${(capped % 60).toString().padStart(2, "0")}`;
}

/** Lazy E2EE voice bubble: tap downloads, decrypts, caches, and plays. */
export function VoiceBubble({
  cacheId,
  durationMs,
  source,
  connId,
  peerKey,
  mine,
}: {
  cacheId: string;
  durationMs: number | null;
  source: VoiceSource | null;
  connId: string | null;
  peerKey: string | null;
  mine: boolean;
}) {
  const colors = useColors();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const ink = mine ? colors.onPrimary : colors.foreground;
  const sub = mine ? colors.onPrimary : colors.muted;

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

  const toggle = async () => {
    if (loading) return;
    if (ready) {
      try {
        if (status.playing) player.pause();
        else {
          const total = status.duration || (durationMs ?? 0) / 1000;
          if (total > 0 && status.currentTime >= total - 0.3) await player.seekTo(0);
          player.play();
        }
      } catch {
        setFailed(true);
      }
      return;
    }
    if (!source) return;
    setLoading(true);
    setFailed(false);
    try {
      const { cacheDecryptedMedia, extensionForMimeType } = await import("@/lib/media-cache");
      const response = await fetch(source.url);
      const buffer = await response.arrayBuffer();
      const plaintext = decryptMedia(connId, peerKey, new Uint8Array(buffer), source.wrappedDek);
      const uri = await cacheDecryptedMedia(`vox-${cacheId}`, extensionForMimeType(source.mimeType), source.mimeType, plaintext);
      player.replace({ uri });
      player.play();
      setReady(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const total = status.duration || (durationMs ?? 0) / 1000;
  const progress = total > 0 ? Math.min(1, status.currentTime / total) : 0;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={status.playing ? "Pause voice message" : "Play voice message"} onPress={toggle} style={styles.row}>
      <View style={[styles.playButton, { backgroundColor: mine ? "rgba(255,255,255,0.22)" : colors.soft }]}>
        {loading ? (
          <ActivityIndicator size="small" color={ink} />
        ) : (
          <Text style={[styles.playGlyph, { color: ink }]}>{status.playing ? "❚❚" : "▶"}</Text>
        )}
      </View>
      <View style={styles.trackWrap}>
        <View style={[styles.track, { backgroundColor: mine ? "rgba(255,255,255,0.35)" : colors.border }]}>
          <View style={[styles.fill, { backgroundColor: ink, width: `${Math.round(progress * 100)}%` }]} />
        </View>
        <Text style={[styles.time, { color: sub }]}>
          {failed ? "Couldn't load · tap to retry" : ready || status.currentTime > 0 ? `${clock(status.currentTime)} / ${total > 0 ? clock(total) : formatDuration(durationMs)}` : formatDuration(durationMs)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minWidth: 190, paddingVertical: 4 },
  playButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  playGlyph: { fontSize: 15, fontWeight: "800" },
  trackWrap: { flex: 1, marginLeft: 10 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 2 },
  time: { fontSize: 11, lineHeight: 15, marginTop: 4, fontWeight: "600" },
});
