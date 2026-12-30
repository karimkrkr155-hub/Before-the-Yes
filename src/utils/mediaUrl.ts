// Pure helpers for token-free protected Our Secret media URLs.
// Shared across client components so Firebase Storage download tokens are never exposed in UI.

const STORAGE_TOKEN_RE = /firebasestorage\.googleapis\.com\/.*[?&]token=/i;
const SAFE_STORAGE_PATH_RE = /^rooms\/[A-Z0-9]{6}\/(secret_boxes|open_when)\/[a-zA-Z0-9_.-]+\/(photos|audio)\/[a-zA-Z0-9_.-]+$/;

export function hasExposedStorageToken(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return STORAGE_TOKEN_RE.test(url);
}

export function isSafeClientStoragePath(storagePath: string | undefined | null, roomId: string): boolean {
  if (!storagePath || typeof storagePath !== 'string') return false;
  if (storagePath.includes('..') || storagePath.includes('\\') || storagePath.includes('//')) return false;
  if (!SAFE_STORAGE_PATH_RE.test(storagePath)) return false;
  return storagePath.startsWith(`rooms/${roomId}/`);
}

export function isProtectedProxyUrl(url: string | undefined | null): boolean {
  return typeof url === 'string' && url.startsWith('/api/secret-media/');
}

export function buildBoxPhotoProxyUrl(roomId: string, boxId: string, photoId: string): string {
  return `/api/secret-media/box/${encodeURIComponent(roomId)}/${encodeURIComponent(boxId)}/photo/${encodeURIComponent(photoId)}`;
}

export function buildBoxSongProxyUrl(roomId: string, boxId: string): string {
  return `/api/secret-media/box/${encodeURIComponent(roomId)}/${encodeURIComponent(boxId)}/song`;
}

export function buildBoxCoverProxyUrl(roomId: string, fileName: string): string {
  return `/api/secret-media/cover/${encodeURIComponent(roomId)}/${encodeURIComponent(fileName)}`;
}

export function buildOpenWhenPhotoProxyUrl(roomId: string, envId: string): string {
  return `/api/secret-media/open-when/${encodeURIComponent(roomId)}/${encodeURIComponent(envId)}/photo`;
}

export function resolveSafeCoverUrl(roomId: string, rawCoverUrl: string | undefined | null): string {
  if (!rawCoverUrl || typeof rawCoverUrl !== 'string') return '';
  const trimmed = rawCoverUrl.trim();
  if (!trimmed) return '';
  if (isProtectedProxyUrl(trimmed)) return trimmed;
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  // Never expose legacy Firebase Storage download tokens directly in cover images
  if (hasExposedStorageToken(trimmed)) {
    const m = trimmed.match(/\/o\/([^?]+)/);
    if (m) {
      try {
        const decoded = decodeURIComponent(m[1]);
        const coverPrefix = `rooms/${roomId}/secret_boxes/covers/photos/`;
        if (decoded.startsWith(coverPrefix) && !decoded.includes('..')) {
          return buildBoxCoverProxyUrl(roomId, decoded.slice(coverPrefix.length));
        }
      } catch {
        return '';
      }
    }
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function extractStoragePathFromLegacyUrl(url: string | undefined | null): string {
  if (!url || typeof url !== 'string') return '';
  const m = url.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/i);
  if (!m) return '';
  try {
    const decoded = decodeURIComponent(m[1]);
    if (decoded.includes('..') || decoded.includes('\\')) return '';
    return decoded;
  } catch {
    return '';
  }
}
