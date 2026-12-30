import crypto from 'crypto';

export const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
export const ROOM_CODE_RE = /^[A-Z0-9]{6}$/;
export const SAFE_FILENAME_RE = /^[a-zA-Z0-9_.-]{1,180}$/;

export const ALLOWED_GAME_TYPES = new Set([
  'know_each_other',
  'read_my_mind',
  'secret_choice',
  'what_if',
  'guess_emoji',
  'draw_guess',
  'memory_challenge',
  'who_is_more',
  'voice_guess',
  'quick_challenge',
]);

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
]);

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
]);

export function isValidId(val: unknown): val is string {
  return typeof val === 'string' && ID_RE.test(val);
}

export function isValidRoomCode(val: unknown): val is string {
  return typeof val === 'string' && ROOM_CODE_RE.test(val);
}

export function isSafeFilename(val: unknown): val is string {
  return typeof val === 'string' && SAFE_FILENAME_RE.test(val) && !val.includes('..');
}

export function isSafeRoomStoragePath(
  storagePath: unknown,
  roomId: string,
  expectedFolderPrefix?: string
): storagePath is string {
  if (typeof storagePath !== 'string' || !isValidRoomCode(roomId)) return false;
  if (storagePath.length === 0 || storagePath.length > 400) return false;
  if (
    storagePath.includes('..') ||
    storagePath.includes('\\') ||
    storagePath.includes('//') ||
    storagePath.includes('\0') ||
    storagePath.includes('?') ||
    storagePath.includes('#')
  ) {
    return false;
  }
  const basePrefix = `rooms/${roomId}/`;
  if (!storagePath.startsWith(basePrefix)) return false;
  if (expectedFolderPrefix && !storagePath.startsWith(`${basePrefix}${expectedFolderPrefix}`)) {
    return false;
  }
  return /^rooms\/[A-Z0-9]{6}\/(secret_boxes|open_when)\/[a-zA-Z0-9_-]+\/(photos|audio)\/[a-zA-Z0-9_.-]+$/.test(
    storagePath
  );
}

export function isAllowedMediaContentType(rawType: string | null | undefined, kind: 'image' | 'audio'): boolean {
  if (!rawType) return false;
  const clean = rawType.split(';')[0].trim().toLowerCase();
  if (clean.includes('svg') || clean.includes('html') || clean.includes('javascript') || clean.includes('xml')) {
    return false;
  }
  return kind === 'image' ? ALLOWED_IMAGE_MIME_TYPES.has(clean) : ALLOWED_AUDIO_MIME_TYPES.has(clean);
}

export function hasExposedStorageToken(url: unknown): boolean {
  return typeof url === 'string' && /firebasestorage\.googleapis\.com\/.*[?&]token=/i.test(url);
}

export function isMediaUnlockedByServerTime(unlockAtMs: number, nowMs: number, allowZero = false): boolean {
  if (!Number.isFinite(unlockAtMs)) return false;
  if (allowZero && unlockAtMs === 0) return true;
  if (unlockAtMs <= 0) return false;
  return nowMs >= unlockAtMs;
}

export function normalizeAnswer(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w))
    .join(' ');
}

export function computeSimilarity(a: string, b: string): number {
  const na = normalizeAnswer(a);
  const nb = normalizeAnswer(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.includes(nb) || nb.includes(na)) return 80;
  const wordsA = new Set(na.split(' '));
  const wordsB = new Set(nb.split(' '));
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared++;
  }
  const union = new Set([...wordsA, ...wordsB]).size;
  return union === 0 ? 0 : Math.round((shared / union) * 100);
}

export function evaluateGameAnswers(params: {
  gameType: string;
  p1Answer: string;
  p2Answer: string;
  p1Guess: string;
  p2Guess: string;
  clueText: string;
}): { matchPercent: number; p1Points: number; p2Points: number } {
  const { gameType, p1Answer, p2Answer, p1Guess, p2Guess, clueText } = params;

  if (gameType === 'know_each_other') {
    const p1Right = computeSimilarity(p1Guess, p2Answer);
    const p2Right = computeSimilarity(p2Guess, p1Answer);
    const matchPercent = Math.round((p1Right + p2Right) / 2);
    return {
      matchPercent,
      p1Points: p1Right >= 70 ? 25 : p1Right >= 40 ? 10 : 5,
      p2Points: p2Right >= 70 ? 25 : p2Right >= 40 ? 10 : 5,
    };
  }
  if (gameType === 'guess_emoji' || gameType === 'draw_guess' || gameType === 'voice_guess') {
    const sim = computeSimilarity(p2Answer, clueText || p1Answer);
    return sim >= 70
      ? { matchPercent: sim, p1Points: 15, p2Points: 25 }
      : { matchPercent: sim, p1Points: 5, p2Points: 10 };
  }
  const matchPercent = computeSimilarity(p1Answer, p2Answer);
  if (matchPercent >= 80) return { matchPercent, p1Points: 25, p2Points: 25 };
  if (matchPercent >= 50) return { matchPercent, p1Points: 15, p2Points: 15 };
  return { matchPercent, p1Points: 10, p2Points: 10 };
}

export function computeCommitment(
  secret: string,
  roomId: string,
  sessionId: string,
  uid: string,
  answer: string
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${roomId}:${sessionId}:${uid}:${normalizeAnswer(answer)}`)
    .digest('hex');
}

export function verifyCommitment(
  secret: string,
  roomId: string,
  sessionId: string,
  uid: string,
  answer: string,
  expectedHex: string
): boolean {
  if (!expectedHex || typeof expectedHex !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedHex)) {
    return false;
  }
  const actualHex = computeCommitment(secret, roomId, sessionId, uid, answer);
  const a = Buffer.from(actualHex, 'hex');
  const b = Buffer.from(expectedHex.toLowerCase(), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function computeLevel(totalPoints: number): number {
  return Math.floor(Math.max(0, totalPoints) / 100) + 1;
}

export function parseRangeHeader(rangeHeader: string | undefined): string | null {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const trimmed = rangeHeader.trim();
  return /^bytes=\d*-\d*$/i.test(trimmed) ? trimmed : null;
}

export function computeResultProof(
  secret: string,
  params: {
    roomId: string;
    sessionId: string;
    p1Uid: string;
    p2Uid: string;
    matchPercent: number;
    p1Points: number;
    p2Points: number;
    winnerUid: string;
  }
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(
      `${params.roomId}:${params.sessionId}:${params.p1Uid}:${params.p2Uid}:${params.matchPercent}:${params.p1Points}:${params.p2Points}:${params.winnerUid}`
    )
    .digest('hex');
}

export function extractLegacyStoragePath(url: string): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/i);
  if (!m) return null;
  try {
    const decoded = decodeURIComponent(m[1]);
    if (decoded.includes('..') || decoded.includes('\\')) return null;
    return decoded;
  } catch {
    return null;
  }
}
