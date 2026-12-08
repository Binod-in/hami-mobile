import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { createVideoPlayer, VideoView, type VideoPlayer } from "expo-video";

import { decryptMedia } from "@/lib/hami-crypto";
import { plum } from "@/lib/design-tokens";

export function formatDuration(durationMs: number | null): string {
  if (durationMs == null || durationMs <= 0) return "";
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export type VideoSource = { url: string; wrappedDek: string; mimeType: string };

/**
 * Lazy E2EE video tile: tap downloads, decrypts, caches, and plays inline.
 * Shared by chat bubbles and the gallery player.
 */
export function VideoBubble({
  cacheId,
  durationMs,
  source,
  connId,
  peerKey,
  style,
}: {
  cacheId: string;
  durationMs: number | null;
  source: VideoSource | null;
  connId: string | null;
  peerKey: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const [fileUri, setFileUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [player, setPlayer] = useState<VideoPlayer | null>(null);

  useEffect(() => {
    return () => {
      try {
        player?.release();
      } catch {
        // Already released.
      }
    };
  }, [player]);

  const load = async () => {
    if (!source || loading || fileUri) return;
    setLoading(true);
    setFailed(false);
    try {
      const { cacheDecryptedMedia, extensionForMimeType } = await import("@/lib/media-cache");
      const response = await fetch(source.url);
      const buffer = await response.arrayBuffer();
      const plaintext = decryptMedia(connId, peerKey, new Uint8Array(buffer), source.wrappedDek);
      const uri = await cacheDecryptedMedia(`vid-${cacheId}`, extensionForMimeType(source.mimeType), source.mimeType, plaintext);
      const next = createVideoPlayer({ uri });
      next.play();
      setFileUri(uri);
      setPlayer(next);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  if (fileUri && player) {
    return <VideoView player={player} style={[styles.videoPlayer, style]} contentFit="contain" allowsFullscreen nativeControls />;
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={failed ? "Retry video" : "Play video"} onPress={load} style={[styles.videoTile, { backgroundColor: plum.bg }, style]}>
      {loading ? (
        <ActivityIndicator color={plum.text} />
      ) : (
        <View style={styles.videoTileInner}>
          <Text style={styles.videoPlayGlyph}>▶</Text>
          <Text style={styles.videoMeta}>{failed ? "Couldn't load · tap to retry" : `Video${durationMs ? ` · ${formatDuration(durationMs)}` : ""}`}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  videoTile: { width: 200, height: 150, maxWidth: "100%", borderRadius: 13, marginBottom: 6, alignItems: "center", justifyContent: "center" },
  videoTileInner: { alignItems: "center", paddingHorizontal: 12 },
  videoPlayGlyph: { color: "#FFF9F7", fontSize: 34, marginBottom: 8 },
  videoMeta: { color: "#DABEC3", fontSize: 11, lineHeight: 15, fontWeight: "700", textAlign: "center" },
  videoPlayer: { width: 200, height: 150, maxWidth: "100%", borderRadius: 13, marginBottom: 6 },
});
