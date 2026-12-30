// Firebase Emulator Security Rules Test Suite for LOVE DUEL
// Requires Java + Firebase CLI + @firebase/rules-unit-testing installed locally:
//   npm i -D @firebase/rules-unit-testing
//   firebase emulators:exec --only firestore,storage "node --test tests/emulator/security.test.mjs"
//
// NOTE: This suite cannot execute inside containers without Java installed.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

let initializeTestEnvironment;
let assertFails;
let assertSucceeds;

try {
  ({ initializeTestEnvironment, assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing'));
} catch {
  console.log('SKIP: @firebase/rules-unit-testing not installed locally.');
  process.exit(0);
}

const PROJECT_ID = 'love-duel-emulator-test';
const ROOM_ID = 'ABC123';
const P1 = 'player_one';
const P2 = 'player_two';
const OUTSIDER = 'outsider_user';

const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const storageRulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

async function makeEnv() {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: rulesText },
    storage: { rules: storageRulesText },
  });
}

test('Blocks 3rd player from joining room and outsiders from reading room data', async () => {
  const env = await makeEnv();
  try {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc(`rooms/${ROOM_ID}`).set({
        roomId: ROOM_ID,
        code: ROOM_ID,
        name: 'Us',
        creatorId: P1,
        partnerId: P2,
        memberUids: [P1, P2],
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    const outsiderDb = env.authenticatedContext(OUTSIDER).firestore();
    await assertFails(outsiderDb.doc(`rooms/${ROOM_ID}`).get());
    await assertFails(
      outsiderDb.doc(`rooms/${ROOM_ID}`).update({
        partnerId: OUTSIDER,
        memberUids: [P1, P2, OUTSIDER],
      })
    );
  } finally {
    await env.cleanup();
  }
});

test('Prevents peeking at partner answer before both submit and blocks overwriting own answer', async () => {
  const env = await makeEnv();
  try {
    const sessionId = 'gs_test_1';
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc(`rooms/${ROOM_ID}`).set({
        roomId: ROOM_ID,
        code: ROOM_ID,
        name: 'Us',
        creatorId: P1,
        partnerId: P2,
        memberUids: [P1, P2],
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}`).set({
        sessionId,
        gameType: 'read_my_mind',
        category: 'romantic',
        status: 'active',
        hostId: P1,
        roundIndex: 1,
        totalRounds: 1,
        promptText: 'Dream trip?',
        promptOptions: [],
        clueText: '',
        drawingData: '',
        audioClue: '',
        submittedUids: [P1],
        revealedP1Uid: '',
        revealedP1Answer: '',
        revealedP2Uid: '',
        revealedP2Answer: '',
        matchPercent: 0,
        p1RoundPoints: 0,
        p2RoundPoints: 0,
        winnerUid: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}/private_answers/${P1}`).set({
        userId: P1,
        answer: 'Paris',
        commitment: '',
        targetGuess: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    const p2Db = env.authenticatedContext(P2).firestore();
    const p1Db = env.authenticatedContext(P1).firestore();
    // P2 cannot peek at P1 answer before submitting
    await assertFails(p2Db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}/private_answers/${P1}`).get());
    // P1 cannot overwrite own locked answer
    await assertFails(
      p1Db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}/private_answers/${P1}`).update({
        answer: 'Tokyo',
      })
    );
    // P1 cannot add P2 UID on P2's behalf
    await assertFails(
      p1Db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}`).update({
        submittedUids: [P1, P2],
      })
    );
    assert.ok(true);
  } finally {
    await env.cleanup();
  }
});

test('Blocks forged game scores, revealed answers, and pre-unlock Our Secret media', async () => {
  const env = await makeEnv();
  try {
    const sessionId = 'gs_test_2';
    const boxId = 'sbox_future';
    const futureMs = Date.now() + 86400_000;
    const pastMs = Date.now() - 86400_000;

    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await db.doc(`rooms/${ROOM_ID}`).set({
        roomId: ROOM_ID,
        code: ROOM_ID,
        name: 'Us',
        creatorId: P1,
        partnerId: P2,
        memberUids: [P1, P2],
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}`).set({
        sessionId,
        gameType: 'read_my_mind',
        category: 'romantic',
        status: 'active',
        hostId: P1,
        roundIndex: 1,
        totalRounds: 1,
        promptText: 'Color?',
        promptOptions: [],
        clueText: '',
        drawingData: '',
        audioClue: '',
        submittedUids: [P1, P2],
        revealedP1Uid: '',
        revealedP1Answer: '',
        revealedP2Uid: '',
        revealedP2Answer: '',
        matchPercent: 0,
        p1RoundPoints: 0,
        p2RoundPoints: 0,
        winnerUid: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}/private_answers/${P1}`).set({
        userId: P1,
        answer: 'Purple',
        commitment: '',
        targetGuess: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}/private_answers/${P2}`).set({
        userId: P2,
        answer: 'Pink',
        commitment: '',
        targetGuess: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}`).set({
        id: boxId,
        title: 'Future Box',
        description: '',
        creatorId: P1,
        unlockAtMs: futureMs,
        coverUrl: '',
        themeId: 'plum_velvet',
        mode: 'mutual',
        allowBothContribute: true,
        contributorUids: [P1],
        isSealed: true,
        opened: false,
        deleteRequestedByUid: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}/photos/ph_locked`).set({
        id: 'ph_locked',
        authorId: P1,
        imageUrl: `/api/secret-media/box/${ROOM_ID}/${boxId}/photo/ph_locked`,
        storagePath: `rooms/${ROOM_ID}/secret_boxes/${boxId}/photos/ph_locked.jpg`,
        caption: '',
        date: '2026-12-30',
        unlockAtMs: futureMs,
        createdAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}/song/main`).set({
        id: 'main',
        authorId: P1,
        audioUrl: `/api/secret-media/box/${ROOM_ID}/${boxId}/song`,
        storagePath: `rooms/${ROOM_ID}/secret_boxes/${boxId}/audio/aud_1.mp3`,
        title: 'Our Song',
        artist: '',
        coverUrl: '',
        durationSec: 0,
        unlockAtMs: futureMs,
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/secret_boxes/sbox_past`).set({
        id: 'sbox_past',
        title: 'Unlocked Box',
        description: '',
        creatorId: P1,
        unlockAtMs: pastMs,
        coverUrl: '',
        themeId: 'plum_velvet',
        mode: 'mutual',
        allowBothContribute: true,
        contributorUids: [P1],
        isSealed: true,
        opened: true,
        deleteRequestedByUid: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.doc(`rooms/${ROOM_ID}/secret_boxes/sbox_past/photos/ph_open`).set({
        id: 'ph_open',
        authorId: P1,
        imageUrl: `/api/secret-media/box/${ROOM_ID}/sbox_past/photo/ph_open`,
        storagePath: `rooms/${ROOM_ID}/secret_boxes/sbox_past/photos/ph_open.jpg`,
        caption: '',
        date: '2026-12-28',
        unlockAtMs: pastMs,
        createdAt: new Date(),
      });
    });

    const p1Db = env.authenticatedContext(P1).firestore();
    const p2Db = env.authenticatedContext(P2).firestore();

    // Forged revealed answer must fail
    await assertFails(
      p1Db.doc(`rooms/${ROOM_ID}/game_sessions/${sessionId}`).update({
        status: 'revealed',
        revealedP1Uid: P1,
        revealedP1Answer: 'FORGED',
        revealedP2Uid: P2,
        revealedP2Answer: 'Pink',
        matchPercent: 100,
        p1RoundPoints: 25,
        p2RoundPoints: 25,
        winnerUid: 'tie',
      })
    );

    // Pre-unlock photo & song reads by partner must fail
    await assertFails(p2Db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}/photos/ph_locked`).get());
    await assertFails(p2Db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}/song/main`).get());

    // Post-unlock photo read by partner must succeed
    await assertSucceeds(p2Db.doc(`rooms/${ROOM_ID}/secret_boxes/sbox_past/photos/ph_open`).get());

    // Storing exposed Firebase download token URL must fail
    await assertFails(
      p1Db.doc(`rooms/${ROOM_ID}/secret_boxes/${boxId}/photos/ph_tok`).set({
        id: 'ph_tok',
        authorId: P1,
        imageUrl: 'https://firebasestorage.googleapis.com/v0/b/proj/o/a.jpg?alt=media&token=exposed',
        storagePath: `rooms/${ROOM_ID}/secret_boxes/${boxId}/photos/ph_tok.jpg`,
        caption: '',
        date: '2026-12-30',
        unlockAtMs: futureMs,
        createdAt: new Date(),
      })
    );
  } finally {
    await env.cleanup();
  }
});
