import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRoomCode,
  isValidRoomCodeInput,
  getCairoDayKey,
  computeNextStreak,
  computeDaysTogether,
  computeLevel,
  normalizeAnswer,
  computeAnswerSimilarity,
  scoreRound,
  sanitizeImageUrl,
  formatCountdown,
  isUnlockedByServerTime,
  getCountdownParts,
  formatAudioTime,
  sanitizeStorageFileName,
  validateUploadFile,
} from './gameLogic';

test('generateRoomCode returns 6 valid uppercase alphanumeric chars', () => {
  const code = generateRoomCode();
  assert.equal(code.length, 6);
  assert.equal(isValidRoomCodeInput(code), true);
  assert.equal(isValidRoomCodeInput('ab12!'), false);
});

test('getCairoDayKey formats YYYY-MM-DD in Africa/Cairo timezone', () => {
  // 2026-12-28T22:30:00Z is 2026-12-29T00:30:00 in Cairo (+02:00)
  const key = getCairoDayKey(new Date('2026-12-28T22:30:00Z'));
  assert.equal(key, '2026-12-29');
});

test('computeNextStreak increments consecutive days and resets on gap', () => {
  assert.equal(computeNextStreak(0, '', '2026-12-28'), 1);
  assert.equal(computeNextStreak(4, '2026-12-28', '2026-12-28'), 4);
  assert.equal(computeNextStreak(4, '2026-12-27', '2026-12-28'), 5);
  assert.equal(computeNextStreak(4, '2026-12-20', '2026-12-28'), 1);
});

test('computeDaysTogether calculates non-negative days', () => {
  const days = computeDaysTogether('2026-12-18', new Date('2026-12-28T12:00:00Z'));
  assert.equal(days, 10);
  assert.equal(computeDaysTogether('2030-01-01', new Date('2026-12-28T12:00:00Z')), 0);
});

test('computeLevel levels up every 100 points', () => {
  assert.equal(computeLevel(0), 1);
  assert.equal(computeLevel(99), 1);
  assert.equal(computeLevel(100), 2);
  assert.equal(computeLevel(350), 4);
});

test('normalizeAnswer and similarity handle Arabic variants cleanly', () => {
  assert.equal(normalizeAnswer('أحلى قهوةِ'), 'احلي قهوه');
  assert.equal(computeAnswerSimilarity('أحلى قهوة', 'احلي قهوه'), 100);
  assert.equal(computeAnswerSimilarity('بحر اسكندرية', 'البحر في اسكندرية') >= 50, true);
});

test('scoreRound scores know_each_other and read_my_mind fairly', () => {
  const rmm = scoreRound({ gameType: 'read_my_mind', p1Answer: 'باريس', p2Answer: 'باريس' });
  assert.equal(rmm.matchPercent, 100);
  assert.equal(rmm.p1Points, 25);
  assert.equal(rmm.p2Points, 25);

  const keo = scoreRound({
    gameType: 'know_each_other',
    p1Answer: 'قهوة',
    p2Answer: 'شاي',
    p1Guess: 'شاي',
    p2Guess: 'عصير',
  });
  assert.equal(keo.p1Points, 25);
  assert.equal(keo.p2Points, 5);
});

test('sanitizeImageUrl rejects dangerous schemes and insecure external http', () => {
  assert.equal(sanitizeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeImageUrl('vbscript:msgbox(1)'), '');
  assert.equal(sanitizeImageUrl('data:text/html,hi'), '');
  assert.equal(sanitizeImageUrl('data:image/svg+xml,<svg onload=alert(1)>'), '');
  assert.equal(sanitizeImageUrl('http://example.com/photo.jpg'), '');
  assert.equal(sanitizeImageUrl('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
  assert.equal(sanitizeImageUrl('/src/assets/images/test.jpg'), '/src/assets/images/test.jpg');
});

test('formatCountdown shows remaining days/hours accurately', () => {
  const now = 1_000_000;
  assert.equal(formatCountdown(now - 500, now), '00:00:00');
  assert.equal(formatCountdown(now + 3_661_000, now), '01:01:01');
  assert.equal(formatCountdown(now + 90_000_000, now), '1d 01:00:00');
});

test('isUnlockedByServerTime and getCountdownParts use authoritative server time', () => {
  const serverNow = 1_700_000_000_000;
  assert.equal(isUnlockedByServerTime(serverNow + 60_000, serverNow), false);
  assert.equal(isUnlockedByServerTime(serverNow, serverNow), true);
  assert.equal(isUnlockedByServerTime(serverNow - 10_000, serverNow), true);
  assert.equal(isUnlockedByServerTime(0, serverNow), true);

  const parts = getCountdownParts(serverNow + 2 * 86400_000 + 3 * 3600_000 + 4 * 60_000 + 5_000, serverNow);
  assert.deepEqual(parts, { unlocked: false, days: 2, hours: 3, minutes: 4, seconds: 5 });

  const done = getCountdownParts(serverNow - 100, serverNow);
  assert.deepEqual(done, { unlocked: true, days: 0, hours: 0, minutes: 0, seconds: 0 });
});

test('formatAudioTime formats mm:ss cleanly', () => {
  assert.equal(formatAudioTime(0), '0:00');
  assert.equal(formatAudioTime(65), '1:05');
  assert.equal(formatAudioTime(189.9), '3:09');
  assert.equal(formatAudioTime(-5), '0:00');
});

test('validateUploadFile checks image/audio MIME, blocks SVG, and enforces size limits', () => {
  assert.deepEqual(validateUploadFile({ name: 'photo.jpg', type: 'image/jpeg', size: 500_000 }, 'image'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'PHOTO.WEBP', type: 'image/webp', size: 500_000 }, 'image'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'xss.svg', type: 'image/svg+xml', size: 1200 }, 'image'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'xss.svgz', type: '', size: 1200 }, 'image'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'fake.png', type: 'image/svg+xml', size: 1200 }, 'image'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'doc.pdf', type: 'application/pdf', size: 500_000 }, 'image'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }, 'image'), { ok: false, reason: 'size' });
  assert.deepEqual(validateUploadFile({ name: 'huge.png', type: 'image/png', size: 12 * 1024 * 1024 }, 'image'), { ok: false, reason: 'size' });

  assert.deepEqual(validateUploadFile({ name: 'song.mp3', type: 'audio/mpeg', size: 4 * 1024 * 1024 }, 'audio'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'NOTE.M4A', type: '', size: 2 * 1024 * 1024 }, 'audio'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'script.js', type: 'text/javascript', size: 2000 }, 'audio'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'video.mp4', type: 'video/mp4', size: 2 * 1024 * 1024 }, 'audio'), { ok: false, reason: 'type' });
  assert.deepEqual(validateUploadFile({ name: 'big.mp3', type: 'audio/mpeg', size: 25 * 1024 * 1024 }, 'audio'), { ok: false, reason: 'size' });
});

test('sanitizeStorageFileName strips unsafe path characters', () => {
  assert.equal(sanitizeStorageFileName('../../my love song (1).mp3'), '.._.._my_love_song_1_.mp3');
  assert.equal(sanitizeStorageFileName(''), 'file');
});


