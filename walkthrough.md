# Security Summary

A full security audit and hardening pass was completed across LOVE DUEL's backend API, Firestore security rules, Firebase Storage rules, game evaluation flow, Our Secret vault, WebRTC voice signaling, and client input/upload validation.

### High-Priority Issues Fixed
- **Game Answer Secrecy & Immutability**: Removed update and delete permissions on `private_answers/{userId}` so answers cannot be altered after submission (closing the submit-peek-overwrite loophole). Partner reads are allowed only after both players have submitted and are listed in `submittedUids`.
- **Server-Authoritative Game Evaluation**: Updated `POST /api/games/evaluate` to accept only `{ roomId, sessionId }`, verify room membership, fetch the real immutable `private_answers` documents from Firestore with the caller's verified Firebase ID token, and compute scores server-side. Client-submitted answers are ignored.
- **Atomic Game Round Transactions**: Updated `GamesPanel.tsx` to wrap clue/answer locking and final reveal/scoring in Firestore transactions using deterministic score document IDs (`scores/{sessionId}`) to prevent double-scoring and race conditions.
- **Our Secret Time-Lock & Storage Hardening**: Tightened `storage.rules` to use `allow get` only (no directory listing), block SVG uploads, enforce raster/audio MIME and extension allowlists plus size caps, enforce `isBoxMutable` (`!isSealed && !opened`) on box media mutations, and verify server-time unlock via `firestore.get()` against `unlockAtMs`. Updated `OurSecretPanel.tsx` so Open When photo upload paths use the real Firestore envelope document ID instead of template keys, and disabled upload/delete controls on opened boxes.
- **Firestore Anti-Tamper & Signaling Rules**: Bounded point, win, level, and streak deltas on `members`, `scores`, and `private_world`. Enforced strict caller/callee identity checks on `voice_calls` (including ICE-restart `offerSdp` updates restricted to the caller) and verified parent call membership on `call_signals`. Locked `secret_boxes` and `open_when` against re-opening or reverting once opened.
- **Backend Hardening (`server.ts`)**: Enforced verified Firebase ID tokens and room membership checks on `/api/commitment`, `/api/games/evaluate`, `/api/turn-credentials`, and `/api/love-ai` (when `roomId` is passed). Disabled `x-powered-by`, added standard security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, conditional HSTS), enforced `512kb` JSON limits, added a JSON `404` catch-all for unknown `/api/*` paths, and refused silent ephemeral fallback for `COMMITMENT_SECRET` in production (`HTTP 503` if unset).
- **Client Hygiene & Upload Validation**: Tightened `sanitizeImageUrl()` to block insecure external `http://` URLs and dangerous schemes (`javascript:`, `vbscript:`, `data:`), tightened `validateUploadFile()` to reject `.svg`/`.svgz`/`image/svg+xml`, removed user PII (`userId`, `email`, `providerInfo`) from Firestore error logs in `src/lib/firebase.ts`, and removed raw environment variable names from user-facing settings copy.

- **Second Hardening Pass — Game Session Anti-Tamper**:
  - Updated active `firestore.rules` so `game_sessions` submission requires a real `private_answers/{uid}` document via `existsAfter`/`getAfter`, prevents marking a partner as submitted, requires both real answer docs before revealing or reading partner answers, requires `revealedP1Answer`/`revealedP2Answer` to match immutable `private_answers` verbatim, restricts `p1RoundPoints`/`p2RoundPoints` to `[5, 10, 15, 25]`, checks exact `winnerUid`, binds `scores/{sessionId}` creation verbatim to `getAfter(game_sessions/{sessionId})`, and tightens `members.totalPoints` / `private_world.sharedPoints` delta caps to `50` with exact `level == math.floor(totalPoints / 100) + 1`.
  - Added optional server-side Admin commit path (`FIREBASE_SERVICE_ACCOUNT_JSON`) in `server.ts` with in-flight session dedupe lock, replay prevention (`alreadyRevealed`), and HMAC commitment verification in `/api/games/evaluate` plus duplicate-lock check in `/api/commitment`.
  - Added `firestore.server-strict.rules` for production deployments configured with `FIREBASE_SERVICE_ACCOUNT_JSON` (disables all client writes to revealed game results, `scores`, and `members.{totalPoints,wins,level}`).
- **Second Hardening Pass — Protected Secret Media Proxy & Zero `getDownloadURL`**:
  - Removed all `getDownloadURL()` calls from `src/` so Firebase Storage download tokens are never stored or exposed to clients.
  - Added authenticated backend media proxy routes (`GET /api/secret-media/box/:roomId/:boxId/photo/:photoId`, `GET /api/secret-media/box/:roomId/:boxId/song`, `GET /api/secret-media/cover/:roomId/:fileName`, `GET /api/secret-media/open-when/:roomId/:envId/photo`) verifying Firebase ID token, room membership, server-clock `unlockAtMs`, room-scoped path sanitization, safe MIME allowlist (blocking SVG/HTML/JS), validated `Range` forwarding for audio streaming, `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.
  - Added `POST /api/secret-media/audit-legacy` to report document IDs containing legacy exposed `?token=` URLs without returning token values.
  - Updated `OurSecretPanel.tsx`, `SecretAudioPlayer.tsx`, and added `ProtectedMedia.tsx` (`<ProtectedImage>`) to fetch protected media with `Authorization: Bearer` into scoped in-memory Blob Object URLs revoked on unmount and to reject exposed legacy `?token=` URLs.
  - Updated `firestore.rules` with `hasNoStorageToken(...)` and parent-scoped `isScopedStoragePath(storagePath, roomId, scopeSegment, parentId, mediaKind)` across `secret_boxes/{boxId}/photos`, `secret_boxes/{boxId}/song`, and `open_when/{envId}/content` so unlocked items cannot reference another locked box or envelope's file even within the same room.
  - Enforced `incoming().role` matches `room.creatorId` on `members/{memberUid}` creation (preventing partner `host` role spoofing) and updated `storage.rules` documentation to reflect the token-free `/api/secret-media/*` proxy.
  - Added pre-auth per-IP rate limiting (`120 req/min/IP`) inside `requireFirebaseAuth` and stream error/close cleanup in `streamProtectedStorageObject` (`server.ts`).

### Remaining Limitations & External Setup
- **Container IAM & Server-Strict Mode**: In this preview environment no service account credential is injected, so the active deployed `firestore.rules` uses cross-checked `exists`/`existsAfter`/`get`/`getAfter` constraints. For production deployments where server-only writes are desired, configure `FIREBASE_SERVICE_ACCOUNT_JSON` and deploy `firestore.server-strict.rules`.
- **Production Secrets**: Configure `COMMITMENT_SECRET` (strong random secret), `GEMINI_API_KEY`, and optionally `FIREBASE_SERVICE_ACCOUNT_JSON` and TURN credentials (`TURN_SERVER_URLS`, `TURN_STATIC_SECRET` or `TURN_USERNAME`/`TURN_CREDENTIAL`).
- **Storage Rules Deployment**: `firestore.rules` has been deployed to `data-index-sc70r`. `storage.rules` must be deployed manually in Firebase Console > Storage > Rules (or via Firebase CLI once Storage is enabled).
- **GitHub Delivery**: Local `.git` metadata and the `gh` CLI are not available in this environment, so branch creation (`security/second-hardening`), push, and Pull Request creation could not be executed from the container.

## PoC Verification
- **Firestore Rules ESLint**: `npx eslint firestore.rules firestore.server-strict.rules` exited with code `0` (0 errors).
- **Rules Deployment**: Redeployed hardened `firestore.rules` to `data-index-sc70r` via `fax.DeployRules`.
- **Unit & Negative Security Tests**: `npx --yes tsx --test src/utils/gameLogic.test.ts server/securityHelpers.test.ts` passed **21/21** tests (cross-room/traversal path blocking, SVG/HTML/JS MIME rejection, legacy token detection, pre-unlock vs post-unlock server-time checks, HMAC commitment tamper/replay detection, bounded scoring & proof generation, `Range` header validation, legacy URL path decoding, Arabic normalization, and upload validation).
- **Compile, Type-Check & Production Build**: `compile_applet`, `lint_applet` (`tsc --noEmit`), and `npm run build` all succeeded cleanly.
- **Zero `getDownloadURL` & Static Secret Scan**: Confirmed zero `getDownloadURL()` calls in `src/` (only a comment noting why it is forbidden) and zero secrets or internal env var names in `dist/` or `src/` (only React's internal `dangerouslySetInnerHTML` key in minified bundle).
- **Live HTTP API Checks** (`http://localhost:3000`):
  - `GET /api/health` → `200 OK` (`serverAdminConfigured: false`, `X-Powered-By` absent, security headers present, `X-Frame-Options` omitted for preview iframe).
  - `GET /api/server-time` → `200 OK`.
  - Unauthenticated `GET` on all 4 `/api/secret-media/...` routes and `..%2F` traversal path → `401`.
  - Forged Bearer token `GET` on `/api/secret-media/box/...` → `401`.
  - Unauthenticated & forged `POST` on `/api/secret-media/audit-legacy`, `/api/games/evaluate`, and `/api/commitment` → `401`.
  - Oversized payload (`>512kb`) to `/api/commitment` → `413`.
  - Unknown route `GET /api/does-not-exist` → `404` JSON.
- **Browser Checks (Playwright Headless Chromium)**: Verified `1440x900` and `390x844` Arabic (`dir="rtl"`) landing view with zero horizontal overflow (`scrollW === innerW`) and zero console errors or warnings.
- **Not Executed Locally**: Firebase Firestore/Storage Emulator tests in `tests/emulator/security.test.mjs` (Java is not installed in this container) and two-device live gameplay/WebRTC call verification.
