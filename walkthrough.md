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

### Remaining Limitations & External Setup
- **Firebase Storage Download Tokens**: Direct SDK/REST reads are time-locked in `storage.rules`, but Firebase Storage download URLs returned by `getDownloadURL()` contain a bearer token that bypasses Storage rules for anyone who already possesses the URL. Firestore rules withhold those URLs until `unlockAtMs` passes on the server clock.
- **Production Secrets**: Configure `COMMITMENT_SECRET` (strong random secret) and `GEMINI_API_KEY` on the hosting server; optionally configure TURN credentials (`TURN_SERVER_URLS`, `TURN_STATIC_SECRET` or `TURN_USERNAME`/`TURN_CREDENTIAL`) for reliable mobile-data WebRTC calls.
- **Storage Rules Deployment**: `firestore.rules` has been deployed to `data-index-sc70r`. `storage.rules` must be deployed manually in Firebase Console > Storage > Rules (or via Firebase CLI once Storage is enabled).
- **GitHub Delivery**: Local `.git` metadata and the `gh` CLI are not available in this environment, so branch creation (`security/audit-and-fixes`), push, and Pull Request creation could not be executed from the container.

## PoC Verification
- **Firestore Rules ESLint**: `npx eslint firestore.rules` exited with code `0`.
- **Unit & Negative Security Tests**: `npx --yes tsx --test src/utils/gameLogic.test.ts` passed **13/13** tests (covering SVG/SVGZ rejection, `http://` blocking, `vbscript:`/`data:`/`javascript:` rejection, oversized uploads, server-time unlock checks, Arabic answer normalization, and game scoring).
- **Compile, Type-Check & Production Build**: `compile_applet`, `lint_applet` (`tsc --noEmit`), and `npm run build` all succeeded cleanly.
- **Static Secret & Unsafe Pattern Scan**: Scanned `dist/` and `src/` — zero secret keys, internal env variable names, or unsafe DOM sinks found.
- **Live HTTP API Checks** (`http://localhost:3000`):
  - `GET /api/health` → `200 OK` (booleans only, `X-Powered-By` absent, security headers present).
  - `GET /api/server-time` → `200 OK` (`Cache-Control: no-store`).
  - Unauthenticated and forged-token `POST` to `/api/commitment`, `/api/games/evaluate`, `/api/turn-credentials`, and `/api/love-ai` → all returned `401`.
  - Oversized payload (`>512kb`) to `/api/love-ai` → `413`.
  - Unknown route `GET /api/does-not-exist` → `404` JSON.
- **Browser Checks (Playwright Headless Chromium)**: Verified `1440x900` and `390x844` Arabic (`dir="rtl"`) and English (`dir="ltr"`) auth route (`/?autostart=1`) with zero horizontal overflow and zero console errors or warnings.
- **Not Executed Locally**: Firebase Firestore/Storage Emulator tests (Java is not installed in this container) and two-device live gameplay/WebRTC call verification.
