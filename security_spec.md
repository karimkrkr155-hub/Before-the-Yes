# LOVE DUEL Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict 2-Player Room Isolation**: A room document has `memberUids` with max length 2. Only members in `rooms/{roomId}.memberUids` can read or write any subcollection inside that room.
2. **Third-Party Block**: Once a room has `status == 'active'` and `partnerId != ''`, no third user can read or join that room.
3. **Owner-Only PII & Private AI**: `users/{userId}` and `rooms/{roomId}/love_ai_conversations/{msgId}` are strictly readable only by their owner (`request.auth.uid == userId` / `ownerId`).
4. **Secret Answer Isolation**: A player cannot read `private_answers/{partnerUid}` until the reading player has submitted their own `private_answers/{request.auth.uid}` AND the parent game session status is `revealed` or `completed`.
5. **Time-Locked Future Letters**: A recipient cannot read `future_messages/{messageId}/content/secret` until `request.time.toMillis() >= resource.data.unlockAtMs`.
6. **Single-Claim Daily Surprises**: Once a user's UID is in `claimedByUids`, they cannot claim the same day's surprise twice.
7. **Strict Validation & Timestamps**: All document IDs match `^[a-zA-Z0-9_-]+$`, strings enforce `.size()` bounds, arrays enforce `.size()` bounds, creates enforce `hasAll` + `hasOnly`, updates use `affectedKeys().hasOnly()`, and timestamps match `request.time`.

## 2. The Dirty Dozen Malicious Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read on `/users/u1`.
2. User `u2` reading `/users/u1` (cross-user PII read).
3. Third user `u3` joining an active room where `memberUids` already has `[u1, u2]`.
4. Third user `u3` reading `/rooms/ABC123/chat_messages/m1`.
5. Partner `u2` reading `/rooms/ABC123/love_ai_conversations/msg1` owned by `u1`.
6. Partner `u2` reading `/rooms/ABC123/game_sessions/s1/private_answers/u1` while session `status == 'active'`.
7. Recipient `u2` reading `/rooms/ABC123/future_messages/fm1/content/secret` before `unlockAtMs`.
8. User `u1` creating a `users/u1` document with a shadow field `isAdmin: true`.
9. User `u1` creating a `chat_messages/m1` with `senderId: 'u2'` (identity spoofing).
10. User `u1` updating a room with `memberUids: ['u1','u2','u3']` (3-player overflow).
11. User `u1` updating a `game_sessions/s1` once `status == 'completed'` (terminal state violation).
12. User `u1` creating a document with a forged `createdAt` timestamp or 1.5KB junk document ID.
