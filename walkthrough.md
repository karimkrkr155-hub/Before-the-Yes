# Security Summary

A full technical, security, and launch-readiness audit was performed on **LOVE DUEL** (including **Our Secret / سرّنا**) without rebuilding the app, removing features, or modifying existing data.

## Key Hardening & Fixes Completed

1. **Authenticated Backend API Routes & Abuse Controls**
   - Protected `/api/love-ai`, `/api/turn-credentials`, `/api/commitment`, and `/api/games/evaluate` with cryptographic RS256 Firebase ID token verification using Google's public signing certificates (`Authorization: Bearer <token>`), rejecting unauthenticated or forged tokens with HTTP `401`.
   - Verified caller identity on `/api/commitment` (`userId === req.authUid`).
   - Added per-user and per-IP sliding-window rate limits on all API endpoints, lowered JSON body limits to `512kb`, added `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy: camera=(), geolocation=(), microphone=(self)` headers, and stripped raw upstream error text from `/api/love-ai` responses.
   - Added `apiFetch()` in `src/lib/apiClient.ts` and updated `LoveAiPanel`, `GamesPanel`, and `ChatVoicePanel` to attach Bearer tokens automatically and surface clear localized errors for `401` and `429`.

2. **Firestore Security Rules (Linted & Deployed)**
   - Enforced zero initial score/wins and level `1` on new room member documents.
   - Enforced `submittedUids.size() == 2` before a game session can transition to `revealed`, and required active session status when submitting private answers.
   - Enforced monotonic `claimedByUids` including the caller on daily surprise claims.
   - Enforced `opened == true`, author identity, and matching parent `unlockAtMs` on future message creation/opening.
   - Enforced `deletedForAll == true` for sender delete-for-all and monotonic `readByUids`/`deletedForUids` updates in chat.
   - Restricted notification targets strictly to current members of the room.
   - Synced `DRAFT_firestore.rules` with `firestore.rules`, passed `eslint firestore.rules`, and deployed the rules to Firestore.

3. **Firebase Storage Rules Hardening**
   - Required `authorId` custom metadata matching the authenticated uploader on create/update and restricted deletion to the original author (for tagged files).
   - Updated `OurSecretPanel.tsx` to attach `customMetadata: { authorId: currentUid }` on uploads.
   - Replaced `allow read` with `allow get` to prevent listing paths inside secret boxes before unlock.
   - Restricted image uploads to safe raster formats (`jpeg`, `jpg`, `png`, `webp`, `gif`, `heic`, `heif`, `avif`), excluding SVG.

4. **Server-Time Synchronization & Atomic Daily Rewards**
   - Created shared `useServerClock` hook backed by `/api/server-time` (`Cache-Control: no-store`) and adopted it across `DailySurprisePanel`, `OurWorldPanel`, and `OurSecretPanel` so device clock tampering cannot bypass UI countdowns or daily reset keys.
   - Wrapped daily surprise reward claims in a Firestore transaction with a deterministic daily history document ID (`sh_${dayKey}_${uid}`) to eliminate duplicate rewards from rapid clicks or multiple open tabs.

5. **WebRTC Voice Calls & Microphone Lifecycle**
   - Added safe `try/catch` SDP parsing, `iceRestart` reconnection handling on `disconnected`/`failed` states, error-path track cleanup, and unmount cleanup closing peer connections and releasing microphone tracks in both `ChatVoicePanel` and `GamesPanel`.
   - Confirmed zero call recording and zero automatic microphone activation without explicit user action/consent.

6. **Client State & Account Deletion Fixes**
   - Fixed stale invite-link closure in `App.tsx` by reading `?join=` directly from `window.location.search` inside `onAuthStateChanged`.
   - Fixed stale unread notification counter closure in `RoomWorkspace.tsx` using a ref.
   - Guarded account deletion in `ProfileSettingsPanel.tsx` by checking `lastSignInTime` freshness (within 5 minutes) before removing the Firestore profile document, avoiding orphaned Auth accounts on `requires-recent-login`.

## PoC Verification

- **Unit Tests**: `npx --yes tsx --test src/utils/gameLogic.test.ts` — **13/13 passed**.
- **Rules Linting & Deploy**: `npx eslint firestore.rules` — **0 errors, 0 warnings**; deployed cleanly to Firestore database `ai-studio-c8de92b6-6cec-4d45-812c-a3afd2ae1b31`.
- **Type Check & Production Build**: `compile_applet`, `lint_applet` (`tsc --noEmit`), and `npm run build` — **succeeded with 0 errors**.
- **Production Bundle Secret Scan**: Scanned `dist/` for private keys, API keys, and backend secret identifiers. **0 secrets found** (only the plain UI configuration notice label `GEMINI_API_KEY` in Settings).
- **Live Backend Auth & Headers (`http://localhost:3000`)**:
  - `GET /api/health` -> `HTTP 200` (`geminiConfigured: true`, `turnConfigured: false`) with security headers present.
  - `GET /api/server-time` -> `HTTP 200` (`Cache-Control: no-store`).
  - `POST /api/love-ai` (no token) -> `HTTP 401`.
  - `POST /api/love-ai` (forged token) -> `HTTP 401`.
  - `POST /api/turn-credentials` (no token) -> `HTTP 401`.
  - `POST /api/commitment` (no token) -> `HTTP 401`.
  - `POST /api/games/evaluate` (no token) -> `HTTP 401`.
- **Browser & Responsive Layout Verification (Playwright)**:
  - Arabic RTL Desktop (`1440x900`): `dir="rtl"`, `scrollWidth 1440 === clientWidth 1440`, **0 console errors/warnings**.
  - English LTR Desktop (`1440x900`): `dir="ltr"`, `scrollWidth 1440 === clientWidth 1440`, **0 console errors/warnings**.
  - English LTR Mobile (`390x844`): `dir="ltr"`, `scrollWidth 390 === clientWidth 390`, **0 console errors/warnings**.
  - Arabic RTL Mobile (`390x844`): `dir="rtl"`, `scrollWidth 390 === clientWidth 390`, **0 console errors/warnings**.
  - Auth Screen Mobile (`/?autostart=1`, `390x844`): form rendered cleanly, `scrollWidth 390 === clientWidth 390`, **0 console errors/warnings**.

## External Setup Required Before Public Launch

1. Enable **Email/Password** sign-in in Firebase Console → Authentication → Sign-in method (Google Sign-In is already active).
2. Manually deploy `storage.rules` in Firebase Console → Storage → Rules (automated deployment only publishes `firestore.rules`).
3. Configure **TURN** environment variables (`TURN_SERVER_URLS`, plus `TURN_STATIC_SECRET` or `TURN_USERNAME`/`TURN_CREDENTIAL`) for reliable WebRTC calls over strict mobile 4G/5G networks.
4. Set a persistent `COMMITMENT_SECRET` environment secret in production so game commitment hashes stay consistent across server restarts.
5. For multi-instance public scaling, replace in-memory rate-limit buckets in `server.ts` with a shared store (e.g., Redis) or edge rate limiting.

## Manual Two-Device Tests Required

The headless environment cannot authenticate two separate user accounts or access physical phone microphones/cellular networks. Before public release, verify on two real devices:
- **2-player room limit**: Create a room with Account A, join with Account B, then try joining with Account C (must be denied).
- **Game answer secrecy**: Submit an answer from Account A, verify Account B cannot see or query it until Account B submits, then confirm simultaneous reveal.
- **Our Secret / Future Letters time lock**: Create a locked box/letter with a future timestamp, move one phone's clock forward, and verify Firestore still denies direct reads until server time passes.
- **Chat & Love AI isolation**: Confirm Account B cannot read Account A's Love AI history and cannot edit or delete Account A's chat messages.
- **Storage uploads**: After deploying `storage.rules`, upload a real photo and MP3/M4A file on mobile and verify SVG/oversized files are blocked.
- **WebRTC audio**: Test a call across Wi-Fi and mobile data, test denying mic permission, test hanging up/unmounting mid-call, and verify reconnecting after a brief network drop.
