import type { GameType } from '../types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function isValidRoomCodeInput(raw: string): boolean {
  return /^[A-Z0-9]{6}$/.test(raw.trim().toUpperCase());
}

export function getCairoDayKey(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export function getPreviousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function computeNextStreak(currentStreak: number, lastDayKey: string, todayDayKey: string): number {
  if (!lastDayKey) return 1;
  if (lastDayKey === todayDayKey) return Math.max(1, currentStreak);
  if (lastDayKey === getPreviousDayKey(todayDayKey)) return currentStreak + 1;
  return 1;
}

export function computeDaysTogether(startDateIso: string, now: Date = new Date()): number {
  if (!startDateIso) return 0;
  const start = new Date(startDateIso + 'T00:00:00Z');
  if (Number.isNaN(start.getTime())) return 0;
  const diffMs = now.getTime() - start.getTime();
  return Math.max(0, Math.floor(diffMs / 86400000));
}

export function computeLevel(totalPoints: number): number {
  const pts = Math.max(0, totalPoints);
  return Math.floor(pts / 100) + 1;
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

export function computeAnswerSimilarity(a: string, b: string): number {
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

export function scoreRound(params: {
  gameType: GameType;
  p1Answer: string;
  p2Answer: string;
  p1Guess?: string;
  p2Guess?: string;
  clueText?: string;
}): { matchPercent: number; p1Points: number; p2Points: number } {
  const { gameType, p1Answer, p2Answer, p1Guess = '', p2Guess = '', clueText = '' } = params;

  if (gameType === 'know_each_other') {
    const p1Right = computeAnswerSimilarity(p1Guess, p2Answer);
    const p2Right = computeAnswerSimilarity(p2Guess, p1Answer);
    const matchPercent = Math.round((p1Right + p2Right) / 2);
    return {
      matchPercent,
      p1Points: p1Right >= 70 ? 25 : p1Right >= 40 ? 10 : 5,
      p2Points: p2Right >= 70 ? 25 : p2Right >= 40 ? 10 : 5,
    };
  }

  if (gameType === 'guess_emoji' || gameType === 'draw_guess' || gameType === 'voice_guess') {
    const sim = computeAnswerSimilarity(p2Answer, clueText || p1Answer);
    return {
      matchPercent: sim,
      p1Points: sim >= 70 ? 15 : 5,
      p2Points: sim >= 70 ? 25 : 10,
    };
  }

  const matchPercent = computeAnswerSimilarity(p1Answer, p2Answer);
  if (matchPercent >= 80) return { matchPercent, p1Points: 25, p2Points: 25 };
  if (matchPercent >= 50) return { matchPercent, p1Points: 15, p2Points: 15 };
  return { matchPercent, p1Points: 10, p2Points: 10 };
}

export function sanitizeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
    return '';
  } catch {
    return '';
  }
}

export function formatCountdown(unlockAtMs: number, nowMs: number = Date.now()): string {
  const remaining = Math.max(0, unlockAtMs - nowMs);
  if (remaining === 0) return '00:00:00';
  const totalSec = Math.floor(remaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

export function pickDailyIndex(dayKey: string, total: number): number {
  if (total <= 0) return 0;
  let hash = 0;
  for (let i = 0; i < dayKey.length; i++) {
    hash = (hash * 31 + dayKey.charCodeAt(i)) >>> 0;
  }
  return hash % total;
}

export function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isUnlockedByServerTime(unlockAtMs: number, serverNowMs: number): boolean {
  if (!Number.isFinite(unlockAtMs) || !Number.isFinite(serverNowMs)) return false;
  if (unlockAtMs <= 0) return true;
  return serverNowMs >= unlockAtMs;
}

export interface CountdownParts {
  unlocked: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function getCountdownParts(unlockAtMs: number, serverNowMs: number): CountdownParts {
  const remaining = Math.max(0, unlockAtMs - serverNowMs);
  if (remaining === 0) {
    return { unlocked: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(remaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { unlocked: false, days, hours, minutes, seconds };
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function sanitizeStorageFileName(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_').slice(0, 60);
  return clean || 'file';
}

export function validateUploadFile(
  file: { name: string; type: string; size: number },
  kind: 'image' | 'audio'
): { ok: true } | { ok: false; reason: 'type' | 'size' } {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  if (kind === 'image') {
    if (/\.(svgz?)$/i.test(lowerName) || mime === 'image/svg+xml') {
      return { ok: false, reason: 'type' };
    }
    const allowedExt = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(lowerName);
    const allowedMime = /^image\/(jpeg|jpg|png|webp|gif|heic|heif|avif)$/i.test(mime);
    if (mime ? !allowedMime : !allowedExt) return { ok: false, reason: 'type' };
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) return { ok: false, reason: 'size' };
    return { ok: true };
  }
  const allowedExt = /\.(mp3|m4a|aac|wav|ogg|webm)$/i.test(lowerName);
  const allowedMime = /^audio\/(mpeg|mp3|mp4|x-m4a|m4a|aac|wav|x-wav|ogg|webm)$/i.test(mime);
  if (mime ? !allowedMime : !allowedExt) return { ok: false, reason: 'type' };
  if (file.size <= 0 || file.size > 20 * 1024 * 1024) return { ok: false, reason: 'size' };
  return { ok: true };
}

