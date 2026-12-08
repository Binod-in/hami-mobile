import { Platform } from "react-native";

import { bytesToBase64 } from "@/shared/crypto";

const webUrls = new Map<string, string>();

/**
 * Persists decrypted video/voice bytes for playback and returns a playable
 * URI. Native: cache-directory file (reused per id). Web: in-memory blob URL.
 * Callers pass the attachment id plus a filename extension for the mime type.
 */
export async function cacheDecryptedMedia(id: string, extension: string, mimeType: string, bytes: Uint8Array): Promise<string> {
  if (Platform.OS === "web") {
    const cached = webUrls.get(id);
    if (cached) return cached;
    const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mimeType }));
    webUrls.set(id, url);
    return url;
  }
  const FileSystem = await import("expo-file-system/legacy");
  const base = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!base) throw new Error("No writable cache directory");
  const dir = `${base}hami-media/`;
  const info = await FileSystem.getInfoAsync(dir).catch(() => null);
  if (!info?.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  const uri = `${dir}${id}.${extension}`;
  const existing = await FileSystem.getInfoAsync(uri).catch(() => null);
  if (!existing?.exists) {
    await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: "base64" });
  }
  return uri;
}

export function extensionForMimeType(mimeType: string): string {
  if (mimeType === "video/quicktime") return "mov";
  if (mimeType === "video/webm") return "webm";
  if (mimeType === "video/mp4") return "mp4";
  if (mimeType === "audio/mpeg") return "mp3";
  if (mimeType === "audio/x-m4a" || mimeType === "audio/mp4") return "m4a";
  if (mimeType === "audio/aac") return "aac";
  if (mimeType === "audio/webm") return "webm";
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}
