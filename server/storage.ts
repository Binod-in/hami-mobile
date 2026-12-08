// S3-compatible media storage for HAMI.
//
// Every object key is opaque (`hami/<purpose>/<uuid>.<ext>`): it carries no
// user id, no sequential id, and nothing guessable. Reads always go through
// short-lived signed URLs that are only issued after an authorization check
// by the caller (tRPC procedure or /api/media route).
//
// When no S3 credentials are configured, every operation throws
// StorageNotConfiguredError so API layers can return an explicit
// "not configured" state instead of pretending uploads work.

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import { BadRequestError, StorageNotConfiguredError } from "../shared/_core/errors.js";
import { ENV } from "./_core/env";

export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const ALLOWED_VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type AllowedVideoMimeType = (typeof ALLOWED_VIDEO_MIME_TYPES)[number];

export const ALLOWED_AUDIO_MIME_TYPES = ["audio/mp4", "audio/x-m4a", "audio/aac", "audio/mpeg", "audio/webm"] as const;
export type AllowedAudioMimeType = (typeof ALLOWED_AUDIO_MIME_TYPES)[number];

export type AllowedMediaMimeType = AllowedImageMimeType | AllowedVideoMimeType | AllowedAudioMimeType;

export const MAX_CHAT_IMAGE_BYTES = 10_000_000;
export const MAX_VIDEO_BYTES = 100_000_000;
export const MAX_VOICE_BYTES = 25_000_000;
export const MAX_AVATAR_BYTES = 5_000_000;
export const MEDIA_DOWNLOAD_URL_TTL_SECONDS = 15 * 60;
export const MEDIA_UPLOAD_URL_TTL_SECONDS = 10 * 60;

export type MediaPurpose = "chat" | "memory" | "gallery" | "avatar" | "generated";

export function isStorageConfigured(): boolean {
  return Boolean(ENV.s3Endpoint && ENV.s3Bucket && ENV.s3AccessKeyId && ENV.s3SecretAccessKey);
}

function requireStorageConfig() {
  if (!isStorageConfigured()) throw StorageNotConfiguredError();
  return {
    endpoint: ENV.s3Endpoint,
    region: ENV.s3Region,
    bucket: ENV.s3Bucket,
    accessKeyId: ENV.s3AccessKeyId,
    secretAccessKey: ENV.s3SecretAccessKey,
    forcePathStyle: ENV.s3ForcePathStyle,
  };
}

let _client: S3Client | null = null;

function getS3Client(): S3Client {
  const config = requireStorageConfig();
  if (!_client) {
    _client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }
  return _client;
}

function extensionForMimeType(mimeType: AllowedMediaMimeType): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "video/webm":
      return "webm";
    case "audio/mp4":
    case "audio/x-m4a":
      return "m4a";
    case "audio/aac":
      return "aac";
    case "audio/mpeg":
      return "mp3";
    case "audio/webm":
      return "webm";
  }
}

export function buildStorageKey(purpose: MediaPurpose, mimeType: AllowedMediaMimeType): string {
  return `hami/${purpose}/${randomUUID()}.${extensionForMimeType(mimeType)}`;
}

function sniffImageMimeType(bytes: Uint8Array): AllowedImageMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

export function validateImageMetadata(input: {
  mimeType: string;
  byteSize: number;
  maxBytes: number;
  allowed?: readonly string[];
}): AllowedMediaMimeType {
  const allowed = input.allowed ?? ALLOWED_IMAGE_MIME_TYPES;
  if (!(allowed as readonly string[]).includes(input.mimeType)) {
    const wantsVideo = allowed.some((mime) => mime.startsWith("video/"));
    const wantsAudio = allowed.some((mime) => mime.startsWith("audio/"));
    throw BadRequestError(
      wantsVideo && wantsAudio
        ? "Unsupported file type. Use an image, video, or voice recording."
        : wantsVideo
          ? "Unsupported file type. Use JPEG, PNG, WebP, MP4, MOV, or WebM."
          : "Unsupported image type. Use JPEG, PNG, or WebP.",
    );
  }
  if (!Number.isInteger(input.byteSize) || input.byteSize <= 0 || input.byteSize > input.maxBytes) {
    throw BadRequestError(`File must be between 1 byte and ${input.maxBytes} bytes.`);
  }
  return input.mimeType as AllowedMediaMimeType;
}

export function validateImageBytes(bytes: Uint8Array, claimedMimeType: AllowedImageMimeType): void {
  const actual = sniffImageMimeType(bytes);
  if (!actual) throw BadRequestError("The uploaded file is not a valid JPEG, PNG, or WebP image.");
  if (actual !== claimedMimeType) throw BadRequestError("Image content does not match the declared type.");
}

export async function putMediaObject(input: {
  purpose: MediaPurpose;
  bytes: Uint8Array;
  mimeType: string;
  maxBytes: number;
  allowed?: readonly string[];
  /** Ciphertext uploads: skip content sniffing (impossible on ciphertext) and allow tag overhead. */
  encrypted?: boolean;
}): Promise<{ key: string; byteSize: number }> {
  const config = requireStorageConfig();
  const budget = input.encrypted ? input.maxBytes + 64 : input.maxBytes;
  const mimeType = validateImageMetadata({ mimeType: input.mimeType, byteSize: input.bytes.byteLength, maxBytes: budget, allowed: input.allowed });
  if (!input.encrypted) {
    if (mimeType.startsWith("video/")) throw BadRequestError("Only encrypted video uploads are supported.");
    validateImageBytes(input.bytes, mimeType as AllowedImageMimeType);
  }
  const key = buildStorageKey(input.purpose, mimeType);
  await getS3Client().send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    Body: input.bytes,
    ContentType: mimeType,
    ContentLength: input.bytes.byteLength,
  }));
  return { key, byteSize: input.bytes.byteLength };
}

export async function issueMediaUploadUrl(input: {
  purpose: MediaPurpose;
  mimeType: string;
  byteSize: number;
  maxBytes: number;
  allowed?: readonly string[];
}): Promise<{ key: string; url: string; expiresAt: string }> {
  const config = requireStorageConfig();
  const mimeType = validateImageMetadata({ ...input, maxBytes: input.maxBytes + 64, allowed: input.allowed });
  const key = buildStorageKey(input.purpose, mimeType);
  // Ciphertext is always uploaded as octet-stream; the claimed image type is
  // client-attested metadata for the database record only.
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: "application/octet-stream",
    ContentLength: input.byteSize,
  });
  const url = await getSignedUrl(getS3Client(), command, { expiresIn: MEDIA_UPLOAD_URL_TTL_SECONDS });
  return { key, url, expiresAt: new Date(Date.now() + MEDIA_UPLOAD_URL_TTL_SECONDS * 1000).toISOString() };
}

export async function verifyUploadedObject(input: {
  key: string;
  maxBytes: number;
}): Promise<{ byteSize: number }> {
  const config = requireStorageConfig();
  const head = await getS3Client().send(new HeadObjectCommand({ Bucket: config.bucket, Key: input.key }));
  const byteSize = head.ContentLength ?? 0;
  validateImageMetadata({ mimeType: "image/jpeg", byteSize, maxBytes: input.maxBytes + 64 });
  return { byteSize };
}

export async function getMediaDownloadUrl(
  key: string,
  expiresInSeconds: number = MEDIA_DOWNLOAD_URL_TTL_SECONDS,
): Promise<string> {
  const config = requireStorageConfig();
  return getSignedUrl(
    getS3Client(),
    new GetObjectCommand({ Bucket: config.bucket, Key: key }),
    { expiresIn: expiresInSeconds },
  );
}

export async function deleteMediaObject(key: string): Promise<void> {
  const config = requireStorageConfig();
  await getS3Client().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}

/** Best-effort cleanup for account/connection removal: skips silently when unconfigured, warns and continues on failure. */
export async function deleteMediaKeysBestEffort(keys: string[]): Promise<void> {
  if (keys.length === 0 || !isStorageConfigured()) return;
  for (const key of keys) {
    try {
      await deleteMediaObject(key);
    } catch (error) {
      console.warn("[Storage] best-effort delete failed:", key, error);
    }
  }
}

const MEDIA_KEY_PATTERNS: Record<MediaPurpose, RegExp> = {
  chat: /^hami\/chat\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov|webm|m4a|aac|mp3)$/,
  memory: /^hami\/memory\/[0-9a-f-]{36}\.(jpg|png|webp)$/,
  gallery: /^hami\/gallery\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov|webm)$/,
  avatar: /^hami\/avatar\/[0-9a-f-]{36}\.(jpg|png|webp)$/,
  generated: /^hami\/generated\/[0-9a-f-]{36}\.(jpg|png|webp)$/,
};

/** Rejects keys that were not issued by this adapter (path traversal, foreign objects, wrong purpose). */
export function assertMediaKey(key: string, purpose: MediaPurpose): void {
  if (!MEDIA_KEY_PATTERNS[purpose].test(key)) throw BadRequestError("That media reference is not valid");
}

/** Resolves a profile avatar to a signed URL, falling back to the legacy URL when unconfigured. */
export async function resolveAvatarUrl(profile: {
  avatarUrl: string | null;
  avatarStorageKey: string | null;
}): Promise<string | null> {
  if (profile.avatarStorageKey && isStorageConfigured()) {
    try {
      return await getMediaDownloadUrl(profile.avatarStorageKey);
    } catch {
      return profile.avatarUrl;
    }
  }
  return profile.avatarUrl;
}

/** Attaches a short-lived signed `url` to each row, or null when storage is not configured. */
export async function withDownloadUrls<T extends { storageKey: string }>(
  items: T[],
): Promise<Array<T & { url: string | null }>> {
  if (!isStorageConfigured()) return items.map((item) => ({ ...item, url: null }));
  return Promise.all(items.map(async (item) => ({ ...item, url: await getMediaDownloadUrl(item.storageKey) })));
}
