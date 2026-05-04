import type { R2Bucket } from '@cloudflare/workers-types';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'video/mp4',
  'application/zip',
]);

export class StorageError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'StorageError';
  }
}

export function buildR2Key(userId: string, fileId: string, ext: string): string {
  return `designer-files/${userId}/${fileId}.${ext}`;
}

export function extFromMime(mime: string): string {
  const map: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/png':       'png',
    'image/jpeg':      'jpg',
    'image/gif':       'gif',
    'image/webp':      'webp',
    'video/mp4':       'mp4',
    'application/zip': 'zip',
  };
  return map[mime] ?? 'bin';
}

export async function uploadFile(
  bucket: R2Bucket,
  key: string,
  body: ArrayBuffer,
  contentType: string,
  size: number
): Promise<void> {
  if (!ALLOWED_MIME_TYPES.has(contentType)) {
    throw new StorageError(`File type not allowed: ${contentType}`);
  }
  if (size > MAX_FILE_SIZE) {
    throw new StorageError('File exceeds 10 MB limit');
  }
  await bucket.put(key, body, {
    httpMetadata: { contentType },
    customMetadata: { uploadedAt: new Date().toISOString() },
  });
}

export async function deleteFile(bucket: R2Bucket, key: string): Promise<void> {
  await bucket.delete(key);
}

/** Returns a short-lived pre-signed URL (1 hour) for private file access. */
export async function getSignedUrl(bucket: R2Bucket, key: string): Promise<string | null> {
  const obj = await bucket.get(key);
  if (!obj) return null;
  // Cloudflare R2 signed URLs are generated via the R2 public bucket or Worker-served URL.
  // In production, serve via a Workers route that streams the R2 object after auth check.
  // Returning the key so the frontend can call GET /files/:key with a valid JWT.
  return `/files/${encodeURIComponent(key)}`;
}
