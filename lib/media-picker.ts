import * as ImagePicker from "expo-image-picker";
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
