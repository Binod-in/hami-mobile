import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";
import { sniffImageMimeType } from "@/lib/hami-crypto";
import { base64ToBytes } from "@/shared/crypto";

export type PickedImage = {
  uri: string;
  base64: string | null;
  width: number;
  height: number;
};

/** Single image-library entry point used by chat, gallery, and avatar flows. */
export async function pickImageFile(options?: {
  aspect?: [number, number];
  base64?: boolean;
  quality?: number;
}): Promise<PickedImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: options?.aspect,
    quality: options?.quality ?? 0.82,
    base64: options?.base64 ?? false,
  });
  if (result.canceled || !result.assets[0]?.uri) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, base64: asset.base64 ?? null, width: asset.width, height: asset.height };
}

export type PickedMedia = {
  uri: string;
  width: number;
  height: number;
  durationMs: number | null;
  mediaType: "image" | "video";
};

export const MAX_IMAGE_BYTES = 10_000_000;
export const MAX_VIDEO_BYTES = 100_000_000;

/** Photo-or-video library entry point used by chat and gallery. No cropping: videos cannot be edited. */
export async function pickMediaFile(options?: { quality?: number }): Promise<PickedMedia | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsEditing: false,
    quality: options?.quality ?? 0.82,
  });
  if (result.canceled || !result.assets[0]?.uri) return null;
  const asset = result.assets[0];
  // Duration units differ by platform: seconds on web, milliseconds on native.
  const rawDuration = typeof asset.duration === "number" ? asset.duration : null;
  const durationMs = rawDuration == null ? null : Platform.OS === "web" ? Math.round(rawDuration * 1000) : Math.round(rawDuration);
  return {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    durationMs,
    mediaType: asset.type === "video" ? "video" : "image",
  };
}

/** Reads picked asset bytes on every platform (fetch for web blob URIs, file-system elsewhere). */
export async function readMediaBytes(uri: string): Promise<Uint8Array> {
  try {
    if (uri.startsWith("blob:") || uri.startsWith("data:")) {
      const response = await fetch(uri);
      return new Uint8Array(await response.arrayBuffer());
    }
    const FileSystem = await import("expo-file-system/legacy");
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: "base64" });
    return base64ToBytes(base64);
  } catch {
    throw new ImageValidationError("That file could not be read.");
  }
}

/** Magic-byte sniffing for accepted video containers (ISO BMFF incl. MOV, WebM). */
export function sniffVideoMimeType(bytes: Uint8Array): "video/mp4" | "video/quicktime" | "video/webm" | null {
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0);
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

/**
 * Validates media type and size before encryption or upload. Photos cap at
 * 10 MB, videos at 100 MB; errors name the real cap.
 */
export function validateMediaBytes(
  bytes: Uint8Array,
  noun: "photo" | "video" | "file",
): { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime" | "video/webm" } {
  const image = sniffImageMimeType(bytes);
  if (image) {
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new ImageValidationError("Choose a photo smaller than 10 MB.");
    return { bytes, mimeType: image };
  }
  const video = sniffVideoMimeType(bytes);
  if (video) {
    if (bytes.byteLength > MAX_VIDEO_BYTES) throw new ImageValidationError("Choose a video smaller than 100 MB.");
    return { bytes, mimeType: video };
  }
  throw new ImageValidationError(
    noun === "video" ? "Choose an MP4, MOV, or WebM video." : noun === "photo" ? "Choose a JPEG, PNG, or WebP photo." : "Choose a photo (JPEG, PNG, WebP) or video (MP4, MOV, WebM).",
  );
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageValidationError";
  }
}

/**
 * Decodes base64 image data and validates type and size before encryption or
 * upload. The server only ever sees ciphertext, so content sniffing happens
 * here on the device.
 */
export function decodeAndValidateImage(
  base64: string,
  maxBytes: number,
  noun: "image" | "photo",
): { bytes: Uint8Array; mimeType: "image/jpeg" | "image/png" | "image/webp" } {
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    throw new ImageValidationError("That file could not be read.");
  }
  const sniffed = sniffImageMimeType(bytes);
  if (!sniffed || bytes.byteLength > maxBytes) {
    const limitMb = Math.round(maxBytes / 1_000_000);
    throw new ImageValidationError(`Choose a JPEG, PNG, or WebP ${noun} smaller than ${limitMb} MB.`);
  }
  return { bytes, mimeType: sniffed };
}
