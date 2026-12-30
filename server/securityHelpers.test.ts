import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeRoomStoragePath,
  isAllowedMediaContentType,
  hasExposedStorageToken,
  isMediaUnlockedByServerTime,
  computeCommitment,
  verifyCommitment,
  evaluateGameAnswers,
  computeResultProof,
  parseRangeHeader,
  extractLegacyStoragePath,
} from './securityHelpers';

test('isSafeRoomStoragePath enforces room scoping and blocks traversal', () => {
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/sbox_1/photos/ph_1.jpg', 'ABC123', 'secret_boxes/sbox_1/photos/'),
    true
  );
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/sbox_1/audio/aud_1.mp3', 'ABC123', 'secret_boxes/sbox_1/audio/'),
    true
  );
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/open_when/ow_1/photos/img_1.webp', 'ABC123', 'open_when/ow_1/photos/'),
    true
  );
  // Cross-room attempt
  assert.equal(
    isSafeRoomStoragePath('rooms/OTHER1/secret_boxes/sbox_1/photos/ph_1.jpg', 'ABC123', 'secret_boxes/sbox_1/photos/'),
    false
  );
  // Path traversal attempts
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/../other/photos/ph_1.jpg', 'ABC123'),
    false
  );
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/sbox_1/photos/a.jpg?token=xyz', 'ABC123'),
    false
  );
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/sbox_1/photos/a\\b.jpg', 'ABC123'),
    false
  );
  // Wrong box folder
  assert.equal(
    isSafeRoomStoragePath('rooms/ABC123/secret_boxes/sbox_2/photos/ph_1.jpg', 'ABC123', 'secret_boxes/sbox_1/photos/'),
    false
  );
});

test('isAllowedMediaContentType allows safe raster/audio and blocks SVG/HTML/JS', () => {
  assert.equal(isAllowedMediaContentType('image/jpeg', 'image'), true);
  assert.equal(isAllowedMediaContentType('image/webp; charset=binary', 'image'), true);
  assert.equal(isAllowedMediaContentType('image/svg+xml', 'image'), false);
  assert.equal(isAllowedMediaContentType('text/html', 'image'), false);
  assert.equal(isAllowedMediaContentType('application/javascript', 'audio'), false);
  assert.equal(isAllowedMediaContentType('audio/mpeg', 'audio'), true);
  assert.equal(isAllowedMediaContentType('audio/mp4', 'audio'), true);
  assert.equal(isAllowedMediaContentType('audio/ogg', 'audio'), true);
  assert.equal(isAllowedMediaContentType('video/mp4', 'audio'), false);
  assert.equal(isAllowedMediaContentType('', 'image'), false);
});

test('hasExposedStorageToken detects legacy Firebase download token URLs', () => {
  assert.equal(
    hasExposedStorageToken('https://firebasestorage.googleapis.com/v0/b/proj/o/a.jpg?alt=media&token=12345'),
    true
  );
  assert.equal(hasExposedStorageToken('/api/secret-media/box/ABC123/sbox_1/photo/ph_1'), false);
  assert.equal(hasExposedStorageToken('https://example.com/photo.jpg'), false);
});

test('isMediaUnlockedByServerTime blocks pre-unlock access and handles Open When unlockAtMs=0', () => {
  const now = 1_700_000_000_000;
  assert.equal(isMediaUnlockedByServerTime(now + 1000, now, false), false);
  assert.equal(isMediaUnlockedByServerTime(now, now, false), true);
  assert.equal(isMediaUnlockedByServerTime(0, now, false), false);
  assert.equal(isMediaUnlockedByServerTime(0, now, true), true);
  assert.equal(isMediaUnlockedByServerTime(now + 5000, now, true), false);
  assert.equal(isMediaUnlockedByServerTime(NaN, now, true), false);
});

test('commitment HMAC detects tampered game answers and cross-session replay', () => {
  const secret = 'test-secret-key-for-hmac-verification-only';
  const digest = computeCommitment(secret, 'ABC123', 'gs_1', 'uid_a', 'باريس');
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_1', 'uid_a', 'باريس', digest), true);
  // Arabic normalization equivalence
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_1', 'uid_a', '  باريس  ', digest), true);
  // Tampered answer
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_1', 'uid_a', 'لندن', digest), false);
  // Replay into different session
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_2', 'uid_a', 'باريس', digest), false);
  // Replay as different user
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_1', 'uid_b', 'باريس', digest), false);
  // Malformed hex
  assert.equal(verifyCommitment(secret, 'ABC123', 'gs_1', 'uid_a', 'باريس', 'not-hex'), false);
});

test('evaluateGameAnswers produces bounded authoritative scores and deterministic proof', () => {
  const r = evaluateGameAnswers({
    gameType: 'read_my_mind',
    p1Answer: 'اسكندرية',
    p2Answer: 'الإسكندرية',
    p1Guess: '',
    p2Guess: '',
    clueText: '',
  });
  assert.equal(r.matchPercent, 100);
  assert.equal(r.p1Points, 25);
  assert.equal(r.p2Points, 25);

  const proofA = computeResultProof('sec', {
    roomId: 'ABC123',
    sessionId: 'gs_1',
    p1Uid: 'u1',
    p2Uid: 'u2',
    matchPercent: r.matchPercent,
    p1Points: r.p1Points,
    p2Points: r.p2Points,
    winnerUid: 'tie',
  });
  const proofB = computeResultProof('sec', {
    roomId: 'ABC123',
    sessionId: 'gs_1',
    p1Uid: 'u1',
    p2Uid: 'u2',
    matchPercent: 0,
    p1Points: 25,
    p2Points: 0,
    winnerUid: 'u1',
  });
  assert.notEqual(proofA, proofB);
});

test('parseRangeHeader allows byte ranges only and rejects injection', () => {
  assert.equal(parseRangeHeader('bytes=0-1023'), 'bytes=0-1023');
  assert.equal(parseRangeHeader('bytes=500-'), 'bytes=500-');
  assert.equal(parseRangeHeader('bytes=0-10;evil=1'), null);
  assert.equal(parseRangeHeader('items=0-5'), null);
});

test('extractLegacyStoragePath decodes object path safely', () => {
  assert.equal(
    extractLegacyStoragePath(
      'https://firebasestorage.googleapis.com/v0/b/demo.firebasestorage.app/o/rooms%2FABC123%2Fsecret_boxes%2Fsbox_1%2Fphotos%2Fph.jpg?alt=media&token=abc'
    ),
    'rooms/ABC123/secret_boxes/sbox_1/photos/ph.jpg'
  );
  assert.equal(
    extractLegacyStoragePath(
      'https://firebasestorage.googleapis.com/v0/b/demo/o/rooms%2F..%2Fsecret.jpg?alt=media&token=abc'
    ),
    null
  );
});
