import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_GAME_TYPES,
  computeCommitment,
  computeLevel,
  computeResultProof,
  evaluateGameAnswers,
  extractLegacyStoragePath,
  hasExposedStorageToken,
  isAllowedMediaContentType,
  isMediaUnlockedByServerTime,
  isSafeFilename,
  isSafeRoomStoragePath,
  isValidId,
  isValidRoomCode,
  parseRangeHeader,
  verifyCommitment,
} from './server/securityHelpers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

// Stable HMAC secret for game answer commitments and server result proofs.
// In production we refuse to silently fall back to an ephemeral secret that changes on restart.
const ENV_COMMITMENT_SECRET = (process.env.COMMITMENT_SECRET || '').trim();
const DEV_FALLBACK_SECRET = IS_PROD ? '' : crypto.randomBytes(32).toString('hex');
if (!ENV_COMMITMENT_SECRET) {
  console.warn(
    IS_PROD
      ? '[LOVE DUEL] COMMITMENT_SECRET is not set in production. /api/commitment will return 503 until configured.'
      : '[LOVE DUEL] COMMITMENT_SECRET is not set; using an in-memory development secret for local preview only.'
  );
}
function getCommitmentSecret(): string | null {
  return ENV_COMMITMENT_SECRET || (IS_PROD ? null : DEV_FALLBACK_SECRET);
}

// Read public Firebase config (projectId, firestoreDatabaseId, storageBucket)
let FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || '').trim();
let FIREBASE_DATABASE_ID = (process.env.FIREBASE_DATABASE_ID || '').trim();
let FIREBASE_STORAGE_BUCKET = (process.env.FIREBASE_STORAGE_BUCKET || '').trim();
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      storageBucket?: string;
    };
    if (!FIREBASE_PROJECT_ID) FIREBASE_PROJECT_ID = String(parsed.projectId || '').trim();
    if (!FIREBASE_DATABASE_ID) FIREBASE_DATABASE_ID = String(parsed.firestoreDatabaseId || '').trim();
    if (!FIREBASE_STORAGE_BUCKET) FIREBASE_STORAGE_BUCKET = String(parsed.storageBucket || '').trim();
  }
} catch {
  // Keep env values if config file unreadable
}
if (!FIREBASE_DATABASE_ID) FIREBASE_DATABASE_ID = '(default)';
if (!FIREBASE_STORAGE_BUCKET && FIREBASE_PROJECT_ID) {
  FIREBASE_STORAGE_BUCKET = `${FIREBASE_PROJECT_ID}.firebasestorage.app`;
}

// Optional Firebase Service Account JSON for strictly server-side privileged Firestore commits
interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}
let serviceAccountCreds: ServiceAccountCreds | null = null;
try {
  const rawSa = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawSa) {
    const parsed = JSON.parse(rawSa) as ServiceAccountCreds;
    if (parsed.client_email && parsed.private_key) {
      serviceAccountCreds = parsed;
    }
  }
} catch {
  console.warn('[LOVE DUEL] Invalid FIREBASE_SERVICE_ACCOUNT_JSON; server admin commits disabled.');
}

let cachedAdminToken = '';
let cachedAdminTokenExpMs = 0;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getAdminAccessToken(): Promise<string | null> {
  if (!serviceAccountCreds) return null;
  if (cachedAdminToken && Date.now() < cachedAdminTokenExpMs - 60_000) {
    return cachedAdminToken;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: serviceAccountCreds.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: serviceAccountCreds.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  signer.end();
  const signature = base64UrlEncode(signer.sign(serviceAccountCreds.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const tokenResp = await fetch(serviceAccountCreds.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenResp.ok) return null;
  const tokData = (await tokenResp.json()) as { access_token?: string; expires_in?: number };
  if (!tokData.access_token) return null;
  cachedAdminToken = tokData.access_token;
  cachedAdminTokenExpMs = Date.now() + Math.max(300, Number(tokData.expires_in || 3600)) * 1000;
  return cachedAdminToken;
}

// Baseline HTTP security headers (iframe-compatible: intentionally omits X-Frame-Options)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(express.json({ limit: '512kb' }));

// Cached Google public X.509 certs for zero-IAM Firebase ID token verification
let cachedCerts: Record<string, string> = {};
let cachedCertsExpMs = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (Object.keys(cachedCerts).length > 0 && now < cachedCertsExpMs) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) throw new Error('Failed to fetch Firebase public certificates');
  const data = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Math.min(21600, Math.max(300, Number(match[1]))) : 3600;
  cachedCerts = data;
  cachedCertsExpMs = now + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(input: string): Buffer {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

interface AuthedRequest extends Request {
  authUid?: string;
  authToken?: string;
}

async function verifyFirebaseBearerToken(token: string): Promise<string | null> {
  if (!FIREBASE_PROJECT_ID || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSig = verifier.verify(cert, base64UrlToBuffer(parts[2]));
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: () => void) {
  const ipKey = `preauth:${req.ip || 'anon'}`;
  const now = Date.now();
  const recent = (rateBuckets.get(ipKey) || []).filter((ts) => now - ts < 60_000);
  if (recent.length >= 120) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
    return;
  }
  recent.push(now);
  rateBuckets.set(ipKey, recent);

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const uid = await verifyFirebaseBearerToken(token);
  if (!uid) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }
  req.authUid = uid;
  req.authToken = token;
  next();
}

// Firestore REST API helpers (forwards verified caller token or optional admin token)
type FirestoreRawValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreRawValue[] };
};

interface FirestoreRawDoc {
  name?: string;
  fields?: Record<string, FirestoreRawValue>;
}

function decodeStringField(fields: Record<string, FirestoreRawValue> | undefined, key: string): string {
  const v = fields?.[key];
  return typeof v?.stringValue === 'string' ? v.stringValue : '';
}

function decodeNumberField(fields: Record<string, FirestoreRawValue> | undefined, key: string): number {
  const v = fields?.[key];
  if (typeof v?.doubleValue === 'number') return v.doubleValue;
  if (typeof v?.integerValue === 'string') return Number(v.integerValue);
  return 0;
}

function decodeStringListField(fields: Record<string, FirestoreRawValue> | undefined, key: string): string[] {
  const vals = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals.map((item) => (typeof item?.stringValue === 'string' ? item.stringValue : '')).filter(Boolean);
}

function encodeDocPath(docPath: string): string {
  return docPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function firestoreDocBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents`;
}

function firestoreFullDocName(docPath: string): string {
  return `projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents/${docPath}`;
}

async function fetchFirestoreDoc(
  docPath: string,
  bearerToken: string
): Promise<{ ok: true; fields: Record<string, FirestoreRawValue> } | { ok: false; status: number }> {
  if (!FIREBASE_PROJECT_ID) return { ok: false, status: 503 };
  const url = `${firestoreDocBaseUrl()}/${encodeDocPath(docPath)}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) return { ok: false, status: resp.status };
  const data = (await resp.json()) as FirestoreRawDoc;
  return { ok: true, fields: data.fields || {} };
}

async function listFirestoreCollection(
  collectionPath: string,
  bearerToken: string,
  pageSize = 50
): Promise<{ ok: true; documents: FirestoreRawDoc[] } | { ok: false; status: number }> {
  if (!FIREBASE_PROJECT_ID) return { ok: false, status: 503 };
  const url = `${firestoreDocBaseUrl()}/${encodeDocPath(collectionPath)}?pageSize=${Math.min(100, Math.max(1, pageSize))}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) return { ok: false, status: resp.status };
  const data = (await resp.json()) as { documents?: FirestoreRawDoc[] };
  return { ok: true, documents: Array.isArray(data.documents) ? data.documents : [] };
}

async function commitServerGameReveal(params: {
  roomId: string;
  sessionId: string;
  gameType: string;
  promptText: string;
  submittedUids: string[];
  p1Uid: string;
  p2Uid: string;
  p1Answer: string;
  p2Answer: string;
  matchPercent: number;
  p1Points: number;
  p2Points: number;
  winnerUid: string;
}): Promise<boolean> {
  const adminToken = await getAdminAccessToken();
  if (!adminToken) return false;

  const sessionPath = `rooms/${params.roomId}/game_sessions/${params.sessionId}`;
  const scorePath = `rooms/${params.roomId}/scores/${params.sessionId}`;
  const p1MemberPath = `rooms/${params.roomId}/members/${params.p1Uid}`;
  const p2MemberPath = `rooms/${params.roomId}/members/${params.p2Uid}`;

  const [p1Doc, p2Doc, scoreExisting] = await Promise.all([
    fetchFirestoreDoc(p1MemberPath, adminToken),
    fetchFirestoreDoc(p2MemberPath, adminToken),
    fetchFirestoreDoc(scorePath, adminToken),
  ]);
  if (scoreExisting.ok) return true; // Already persisted — idempotent!

  const nowIso = new Date().toISOString();
  const writes: unknown[] = [
    {
      update: {
        name: firestoreFullDocName(sessionPath),
        fields: {
          status: { stringValue: 'revealed' },
          submittedUids: { arrayValue: { values: params.submittedUids.map((u) => ({ stringValue: u })) } },
          revealedP1Uid: { stringValue: params.p1Uid },
          revealedP1Answer: { stringValue: params.p1Answer.slice(0, 400) },
          revealedP2Uid: { stringValue: params.p2Uid },
          revealedP2Answer: { stringValue: params.p2Answer.slice(0, 400) },
          matchPercent: { integerValue: String(params.matchPercent) },
          p1RoundPoints: { integerValue: String(params.p1Points) },
          p2RoundPoints: { integerValue: String(params.p2Points) },
          winnerUid: { stringValue: params.winnerUid },
          updatedAt: { timestampValue: nowIso },
        },
      },
      updateMask: {
        fieldPaths: [
          'status',
          'submittedUids',
          'revealedP1Uid',
          'revealedP1Answer',
          'revealedP2Uid',
          'revealedP2Answer',
          'matchPercent',
          'p1RoundPoints',
          'p2RoundPoints',
          'winnerUid',
          'updatedAt',
        ],
      },
    },
    {
      currentDocument: { exists: false },
      update: {
        name: firestoreFullDocName(scorePath),
        fields: {
          id: { stringValue: params.sessionId },
          gameType: { stringValue: params.gameType },
          p1Uid: { stringValue: params.p1Uid },
          p1Score: { integerValue: String(params.p1Points) },
          p2Uid: { stringValue: params.p2Uid },
          p2Score: { integerValue: String(params.p2Points) },
          winnerUid: { stringValue: params.winnerUid },
          matchPercent: { integerValue: String(params.matchPercent) },
          summary: { stringValue: params.promptText.slice(0, 280) },
          createdAt: { timestampValue: nowIso },
        },
      },
    },
  ];

  if (p1Doc.ok) {
    const nextPts = Math.max(0, decodeNumberField(p1Doc.fields, 'totalPoints')) + params.p1Points;
    const nextWins = Math.max(0, decodeNumberField(p1Doc.fields, 'wins')) + (params.winnerUid === params.p1Uid ? 1 : 0);
    writes.push({
      update: {
        name: firestoreFullDocName(p1MemberPath),
        fields: {
          totalPoints: { integerValue: String(nextPts) },
          wins: { integerValue: String(nextWins) },
          level: { integerValue: String(computeLevel(nextPts)) },
          updatedAt: { timestampValue: nowIso },
        },
      },
      updateMask: { fieldPaths: ['totalPoints', 'wins', 'level', 'updatedAt'] },
    });
  }

  if (p2Doc.ok && params.p2Uid !== params.p1Uid) {
    const nextPts = Math.max(0, decodeNumberField(p2Doc.fields, 'totalPoints')) + params.p2Points;
    const nextWins = Math.max(0, decodeNumberField(p2Doc.fields, 'wins')) + (params.winnerUid === params.p2Uid ? 1 : 0);
    writes.push({
      update: {
        name: firestoreFullDocName(p2MemberPath),
        fields: {
          totalPoints: { integerValue: String(nextPts) },
          wins: { integerValue: String(nextWins) },
          level: { integerValue: String(computeLevel(nextPts)) },
          updatedAt: { timestampValue: nowIso },
        },
      },
      updateMask: { fieldPaths: ['totalPoints', 'wins', 'level', 'updatedAt'] },
    });
  }

  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents:commit`;
  const commitResp = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  return commitResp.ok;
}

async function verifyRoomMembership(
  roomId: string,
  uid: string,
  bearerToken: string
): Promise<{ ok: true; memberUids: string[] } | { ok: false; status: number; error: string }> {
  const roomDoc = await fetchFirestoreDoc(`rooms/${roomId}`, bearerToken);
  if (!roomDoc.ok) {
    return {
      ok: false,
      status: roomDoc.status === 404 ? 404 : 403,
      error: roomDoc.status === 404 ? 'Room not found.' : 'Not authorized for this room.',
    };
  }
  const memberUids = decodeStringListField(roomDoc.fields, 'memberUids');
  const status = decodeStringField(roomDoc.fields, 'status');
  if (!memberUids.includes(uid) || status === 'closed') {
    return { ok: false, status: 403, error: 'You are not an active member of this room.' };
  }
  return { ok: true, memberUids };
}

// Streams bytes from Firebase Storage using caller's Firebase ID token (NO download token URL needed!)
async function streamProtectedStorageObject(params: {
  req: AuthedRequest;
  res: Response;
  storagePath: string;
  kind: 'image' | 'audio';
}) {
  const { req, res, storagePath, kind } = params;
  if (!FIREBASE_STORAGE_BUCKET) {
    res.status(503).json({ error: 'Storage bucket is not configured.' });
    return;
  }
  const storageUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(FIREBASE_STORAGE_BUCKET)}/o/${encodeURIComponent(storagePath)}?alt=media`;
  const upstreamHeaders: Record<string, string> = {
    Authorization: `Firebase ${req.authToken}`,
  };
  const safeRange = parseRangeHeader(req.headers.range);
  if (safeRange) upstreamHeaders.Range = safeRange;

  const upstream = await fetch(storageUrl, { headers: upstreamHeaders });
  if (!upstream.ok && upstream.status !== 206) {
    res.status(upstream.status === 404 ? 404 : 403).json({
      error: upstream.status === 404 ? 'Media file not found.' : 'Access denied by storage security rules.',
    });
    return;
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (!isAllowedMediaContentType(contentType, kind)) {
    res.status(415).json({ error: 'Disallowed media content type.' });
    return;
  }

  res.status(upstream.status === 206 ? 206 : 200);
  res.setHeader('Content-Type', contentType.split(';')[0].trim());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Authorization');
  const acceptRanges = upstream.headers.get('accept-ranges');
  if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
  else res.setHeader('Accept-Ranges', 'bytes');
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);

  if (!upstream.body) {
    res.end();
    return;
  }
  const nodeStream = Readable.fromWeb(upstream.body as import('stream/web').ReadableStream);
  nodeStream.on('error', () => {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Media stream interrupted.' });
    } else {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!nodeStream.destroyed) nodeStream.destroy();
  });
  nodeStream.pipe(res);
}

// Lightweight in-memory sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: AuthedRequest, res: Response, next: () => void) => {
    const keyId = req.authUid || req.ip || 'anon';
    const key = `${bucketName}:${keyId}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    if (rateBuckets.size > 5000) {
      for (const [k, arr] of rateBuckets.entries()) {
        if (arr.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

const serverTimeLimiter = createRateLimiter('time', 60, 60_000);
const gameLimiter = createRateLimiter('game', 45, 60_000);
const mediaLimiter = createRateLimiter('media', 90, 60_000);
const turnLimiter = createRateLimiter('turn', 15, 60_000);
const loveAiLimiter = createRateLimiter('love_ai', 20, 60_000);

// In-flight evaluation dedupe lock (prevents concurrent replay races)
const evaluatingSessions = new Set<string>();

// Shared Gemini client (server-side only)
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Health & integration readiness (booleans only — never exposes secret values)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    turnConfigured: Boolean(process.env.TURN_SERVER_URLS),
    commitmentConfigured: Boolean(ENV_COMMITMENT_SECRET),
    serverAdminConfigured: Boolean(serviceAccountCreds),
  });
});

// Authoritative server clock for time-locked Our Secret countdown sync
app.get('/api/server-time', serverTimeLimiter, (_req: Request, res: Response) => {
  const now = new Date();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    nowMs: now.getTime(),
    iso: now.toISOString(),
  });
});

// Cryptographic commitment hash for secret answers (room, session, and user verified)
app.post('/api/commitment', requireFirebaseAuth, gameLimiter, async (req: AuthedRequest, res: Response) => {
  const secret = getCommitmentSecret();
  if (!secret) {
    res.status(503).json({ error: 'Server commitment key is not configured.' });
    return;
  }

  const { roomId, sessionId, userId, answer } = req.body ?? {};
  if (!isValidRoomCode(roomId) || !isValidId(sessionId) || typeof userId !== 'string' || typeof answer !== 'string') {
    res.status(400).json({ error: 'Invalid input.' });
    return;
  }
  if (answer.length === 0 || answer.length > 400) {
    res.status(400).json({ error: 'Answer length must be between 1 and 400 characters.' });
    return;
  }
  if (userId !== req.authUid) {
    res.status(403).json({ error: 'User identity mismatch.' });
    return;
  }

  try {
    const memberCheck = await verifyRoomMembership(roomId, req.authUid, req.authToken!);
    if (!memberCheck.ok) {
      res.status(memberCheck.status).json({ error: memberCheck.error });
      return;
    }

    const sessionDoc = await fetchFirestoreDoc(`rooms/${roomId}/game_sessions/${sessionId}`, req.authToken!);
    if (!sessionDoc.ok) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }
    if (decodeStringField(sessionDoc.fields, 'status') !== 'active') {
      res.status(409).json({ error: 'Game session is no longer active.' });
      return;
    }

    const existingAns = await fetchFirestoreDoc(
      `rooms/${roomId}/game_sessions/${sessionId}/private_answers/${req.authUid}`,
      req.authToken!
    );
    if (existingAns.ok) {
      res.status(409).json({ error: 'Your answer is already locked for this session.' });
      return;
    }

    const digest = computeCommitment(secret, roomId, sessionId, req.authUid, answer);
    res.json({ commitment: digest });
  } catch {
    res.status(502).json({ error: 'Could not verify room or game session.' });
  }
});

// Server-authoritative answer evaluation with replay protection & optional Admin SDK persistence
app.post('/api/games/evaluate', requireFirebaseAuth, gameLimiter, async (req: AuthedRequest, res: Response) => {
  const { roomId, sessionId } = req.body ?? {};
  if (!isValidRoomCode(roomId) || !isValidId(sessionId)) {
    res.status(400).json({ error: 'Valid roomId and sessionId are required.' });
    return;
  }

  const lockKey = `${roomId}:${sessionId}`;
  if (evaluatingSessions.has(lockKey)) {
    res.status(409).json({ error: 'This round is already being evaluated. Please wait a moment.' });
    return;
  }
  evaluatingSessions.add(lockKey);

  try {
    const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
    if (!memberCheck.ok) {
      res.status(memberCheck.status).json({ error: memberCheck.error });
      return;
    }

    const sessionDoc = await fetchFirestoreDoc(`rooms/${roomId}/game_sessions/${sessionId}`, req.authToken!);
    if (!sessionDoc.ok) {
      res.status(404).json({ error: 'Game session not found.' });
      return;
    }

    // Replay guard: if already revealed, return stored authoritative result without re-awarding points
    const currentStatus = decodeStringField(sessionDoc.fields, 'status');
    if (currentStatus === 'revealed' || currentStatus === 'completed') {
      res.json({
        alreadyRevealed: true,
        serverPersisted: true,
        matchPercent: decodeNumberField(sessionDoc.fields, 'matchPercent'),
        p1Points: decodeNumberField(sessionDoc.fields, 'p1RoundPoints'),
        p2Points: decodeNumberField(sessionDoc.fields, 'p2RoundPoints'),
        winnerUid: decodeStringField(sessionDoc.fields, 'winnerUid'),
        p1Uid: decodeStringField(sessionDoc.fields, 'revealedP1Uid'),
        p2Uid: decodeStringField(sessionDoc.fields, 'revealedP2Uid'),
        revealedP1Answer: decodeStringField(sessionDoc.fields, 'revealedP1Answer'),
        revealedP2Answer: decodeStringField(sessionDoc.fields, 'revealedP2Answer'),
        resultProof: '',
      });
      return;
    }

    const gameType = decodeStringField(sessionDoc.fields, 'gameType');
    if (!ALLOWED_GAME_TYPES.has(gameType)) {
      res.status(400).json({ error: 'Unsupported game type.' });
      return;
    }

    const hostId = decodeStringField(sessionDoc.fields, 'hostId');
    const submittedUids = decodeStringListField(sessionDoc.fields, 'submittedUids');
    const uniqueSubmitted = Array.from(new Set(submittedUids));
    if (uniqueSubmitted.length !== 2 || !uniqueSubmitted.includes(req.authUid!)) {
      res.status(409).json({ error: 'Both players must submit their secret answers before reveal.' });
      return;
    }

    const p1Uid = uniqueSubmitted.includes(hostId) ? hostId : uniqueSubmitted[0];
    const p2Uid = uniqueSubmitted.find((u) => u !== p1Uid) || '';
    if (!p2Uid || p1Uid === p2Uid || !memberCheck.memberUids.includes(p1Uid) || !memberCheck.memberUids.includes(p2Uid)) {
      res.status(403).json({ error: 'Invalid session participants.' });
      return;
    }

    // Never trust submittedUids alone: verify BOTH immutable private_answers docs exist and match owner
    const [p1AnsDoc, p2AnsDoc] = await Promise.all([
      fetchFirestoreDoc(`rooms/${roomId}/game_sessions/${sessionId}/private_answers/${p1Uid}`, req.authToken!),
      fetchFirestoreDoc(`rooms/${roomId}/game_sessions/${sessionId}/private_answers/${p2Uid}`, req.authToken!),
    ]);

    if (!p1AnsDoc.ok || !p2AnsDoc.ok) {
      res.status(409).json({ error: 'Secret answer documents are incomplete.' });
      return;
    }

    if (
      decodeStringField(p1AnsDoc.fields, 'userId') !== p1Uid ||
      decodeStringField(p2AnsDoc.fields, 'userId') !== p2Uid
    ) {
      res.status(403).json({ error: 'Answer ownership mismatch.' });
      return;
    }

    const p1Answer = decodeStringField(p1AnsDoc.fields, 'answer').slice(0, 400);
    const p1Guess = decodeStringField(p1AnsDoc.fields, 'targetGuess').slice(0, 400);
    const p1Commit = decodeStringField(p1AnsDoc.fields, 'commitment');
    const p2Answer = decodeStringField(p2AnsDoc.fields, 'answer').slice(0, 400);
    const p2Guess = decodeStringField(p2AnsDoc.fields, 'targetGuess').slice(0, 400);
    const p2Commit = decodeStringField(p2AnsDoc.fields, 'commitment');
    const clueText = decodeStringField(sessionDoc.fields, 'clueText').slice(0, 300);
    const promptText = decodeStringField(sessionDoc.fields, 'promptText').slice(0, 280);

    const secret = getCommitmentSecret();
    if (secret && p1Commit && !verifyCommitment(secret, roomId, sessionId, p1Uid, p1Answer, p1Commit)) {
      res.status(409).json({ error: 'Player 1 answer integrity verification failed.' });
      return;
    }
    if (secret && p2Commit && !verifyCommitment(secret, roomId, sessionId, p2Uid, p2Answer, p2Commit)) {
      res.status(409).json({ error: 'Player 2 answer integrity verification failed.' });
      return;
    }

    const { matchPercent, p1Points, p2Points } = evaluateGameAnswers({
      gameType,
      p1Answer,
      p2Answer,
      p1Guess,
      p2Guess,
      clueText,
    });

    const winnerUid =
      p1Points > p2Points ? p1Uid : p2Points > p1Points ? p2Uid : 'tie';

    // If service account credentials are available, persist reveal + score + member points strictly server-side
    let serverPersisted = false;
    if (serviceAccountCreds) {
      serverPersisted = await commitServerGameReveal({
        roomId,
        sessionId,
        gameType,
        promptText,
        submittedUids: [p1Uid, p2Uid],
        p1Uid,
        p2Uid,
        p1Answer,
        p2Answer,
        matchPercent,
        p1Points,
        p2Points,
        winnerUid,
      }).catch(() => false);
    }

    const resultProof = secret
      ? computeResultProof(secret, {
          roomId,
          sessionId,
          p1Uid,
          p2Uid,
          matchPercent,
          p1Points,
          p2Points,
          winnerUid,
        })
      : '';

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      alreadyRevealed: false,
      serverPersisted,
      matchPercent,
      p1Points,
      p2Points,
      winnerUid,
      p1Uid,
      p2Uid,
      revealedP1Answer: p1Answer,
      revealedP2Answer: p2Answer,
      resultProof,
    });
  } catch {
    res.status(502).json({ error: 'Could not evaluate game round right now.' });
  } finally {
    evaluatingSessions.delete(lockKey);
  }
});

// ============================================================
// Protected Our Secret Media Proxy (NO Firebase Download Tokens!)
// Verifies Firebase ID token + room membership + server unlockAtMs
// before streaming bytes directly from Firebase Storage REST API.
// ============================================================

// 1. Secret Box Album Photo
app.get(
  '/api/secret-media/box/:roomId/:boxId/photo/:photoId',
  requireFirebaseAuth,
  mediaLimiter,
  async (req: AuthedRequest, res: Response) => {
    const { roomId, boxId, photoId } = req.params;
    if (!isValidRoomCode(roomId) || !isValidId(boxId) || !isValidId(photoId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }

      const [boxDoc, photoDoc] = await Promise.all([
        fetchFirestoreDoc(`rooms/${roomId}/secret_boxes/${boxId}`, req.authToken!),
        fetchFirestoreDoc(`rooms/${roomId}/secret_boxes/${boxId}/photos/${photoId}`, req.authToken!),
      ]);
      if (!boxDoc.ok || !photoDoc.ok) {
        const isDenied = (!photoDoc.ok && photoDoc.status === 403) || (!boxDoc.ok && boxDoc.status === 403);
        res.status(isDenied ? 403 : 404).json({
          error: 'Photo is locked or not found.',
        });
        return;
      }

      const authorId = decodeStringField(photoDoc.fields, 'authorId');
      const boxUnlockMs = decodeNumberField(boxDoc.fields, 'unlockAtMs');
      const unlocked = isMediaUnlockedByServerTime(boxUnlockMs, Date.now(), false);
      if (authorId !== req.authUid && !unlocked) {
        res.status(403).json({ error: 'This photo is time-locked until the secret box opens.' });
        return;
      }

      let storagePath = decodeStringField(photoDoc.fields, 'storagePath');
      if (!storagePath) {
        const legacyUrl = decodeStringField(photoDoc.fields, 'imageUrl');
        storagePath = extractLegacyStoragePath(legacyUrl) || '';
      }
      if (!isSafeRoomStoragePath(storagePath, roomId, `secret_boxes/${boxId}/photos/`)) {
        res.status(400).json({ error: 'Invalid photo storage path.' });
        return;
      }

      await streamProtectedStorageObject({ req, res, storagePath, kind: 'image' });
    } catch {
      res.status(502).json({ error: 'Could not retrieve protected photo.' });
    }
  }
);

// 2. Secret Box Song Audio (supports Range seeking!)
app.get(
  '/api/secret-media/box/:roomId/:boxId/song',
  requireFirebaseAuth,
  mediaLimiter,
  async (req: AuthedRequest, res: Response) => {
    const { roomId, boxId } = req.params;
    if (!isValidRoomCode(roomId) || !isValidId(boxId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }

      const [boxDoc, songDoc] = await Promise.all([
        fetchFirestoreDoc(`rooms/${roomId}/secret_boxes/${boxId}`, req.authToken!),
        fetchFirestoreDoc(`rooms/${roomId}/secret_boxes/${boxId}/song/main`, req.authToken!),
      ]);
      if (!boxDoc.ok || !songDoc.ok) {
        const isDenied = (!songDoc.ok && songDoc.status === 403) || (!boxDoc.ok && boxDoc.status === 403);
        res.status(isDenied ? 403 : 404).json({
          error: 'Song is locked or not found.',
        });
        return;
      }

      const authorId = decodeStringField(songDoc.fields, 'authorId');
      const boxUnlockMs = decodeNumberField(boxDoc.fields, 'unlockAtMs');
      const unlocked = isMediaUnlockedByServerTime(boxUnlockMs, Date.now(), false);
      if (authorId !== req.authUid && !unlocked) {
        res.status(403).json({ error: 'This song is time-locked until the secret box opens.' });
        return;
      }

      let storagePath = decodeStringField(songDoc.fields, 'storagePath');
      if (!storagePath) {
        const legacyUrl = decodeStringField(songDoc.fields, 'audioUrl');
        storagePath = extractLegacyStoragePath(legacyUrl) || '';
      }
      if (!isSafeRoomStoragePath(storagePath, roomId, `secret_boxes/${boxId}/audio/`)) {
        res.status(400).json({ error: 'Invalid audio storage path.' });
        return;
      }

      await streamProtectedStorageObject({ req, res, storagePath, kind: 'audio' });
    } catch {
      res.status(502).json({ error: 'Could not retrieve protected audio.' });
    }
  }
);

// 3. Secret Box Cover Image (members only, token-free)
app.get(
  '/api/secret-media/cover/:roomId/:fileName',
  requireFirebaseAuth,
  mediaLimiter,
  async (req: AuthedRequest, res: Response) => {
    const { roomId, fileName } = req.params;
    if (!isValidRoomCode(roomId) || !isSafeFilename(fileName)) {
      res.status(400).json({ error: 'Invalid cover path.' });
      return;
    }

    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }

      const storagePath = `rooms/${roomId}/secret_boxes/covers/photos/${fileName}`;
      if (!isSafeRoomStoragePath(storagePath, roomId, 'secret_boxes/covers/photos/')) {
        res.status(400).json({ error: 'Invalid cover storage path.' });
        return;
      }

      await streamProtectedStorageObject({ req, res, storagePath, kind: 'image' });
    } catch {
      res.status(502).json({ error: 'Could not retrieve cover image.' });
    }
  }
);

// 4. Open When Envelope Photo (time-locked by envelope unlockAtMs)
app.get(
  '/api/secret-media/open-when/:roomId/:envId/photo',
  requireFirebaseAuth,
  mediaLimiter,
  async (req: AuthedRequest, res: Response) => {
    const { roomId, envId } = req.params;
    if (!isValidRoomCode(roomId) || !isValidId(envId)) {
      res.status(400).json({ error: 'Invalid envelope identifier.' });
      return;
    }

    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }

      const [envDoc, contentDoc] = await Promise.all([
        fetchFirestoreDoc(`rooms/${roomId}/open_when/${envId}`, req.authToken!),
        fetchFirestoreDoc(`rooms/${roomId}/open_when/${envId}/content/secret`, req.authToken!),
      ]);
      if (!envDoc.ok || !contentDoc.ok) {
        const isDenied = (!contentDoc.ok && contentDoc.status === 403) || (!envDoc.ok && envDoc.status === 403);
        res.status(isDenied ? 403 : 404).json({
          error: 'Envelope photo is locked or not found.',
        });
        return;
      }

      const authorId = decodeStringField(contentDoc.fields, 'authorId');
      const unlockAtMs = decodeNumberField(envDoc.fields, 'unlockAtMs');
      const unlocked = isMediaUnlockedByServerTime(unlockAtMs, Date.now(), true);
      if (authorId !== req.authUid && !unlocked) {
        res.status(403).json({ error: 'This envelope photo is time-locked until unlock time.' });
        return;
      }

      let storagePath = decodeStringField(contentDoc.fields, 'storagePath');
      if (!storagePath) {
        const legacyUrl = decodeStringField(contentDoc.fields, 'imageUrl');
        storagePath = extractLegacyStoragePath(legacyUrl) || '';
      }
      if (!isSafeRoomStoragePath(storagePath, roomId, `open_when/${envId}/photos/`)) {
        res.status(400).json({ error: 'Invalid envelope photo storage path.' });
        return;
      }

      await streamProtectedStorageObject({ req, res, storagePath, kind: 'image' });
    } catch {
      res.status(502).json({ error: 'Could not retrieve envelope photo.' });
    }
  }
);

// 5. Legacy Download-Token Audit Endpoint (reports IDs only, never exposes tokens!)
app.post(
  '/api/secret-media/audit-legacy',
  requireFirebaseAuth,
  mediaLimiter,
  async (req: AuthedRequest, res: Response) => {
    const { roomId } = req.body ?? {};
    if (!isValidRoomCode(roomId)) {
      res.status(400).json({ error: 'Valid roomId is required.' });
      return;
    }

    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }

      const legacyCovers: string[] = [];
      const legacyPhotos: Array<{ boxId: string; photoId: string }> = [];
      const legacySongs: string[] = [];
      const legacyOpenWhen: string[] = [];

      const boxesRes = await listFirestoreCollection(`rooms/${roomId}/secret_boxes`, req.authToken!, 40);
      if (boxesRes.ok) {
        for (const box of boxesRes.documents) {
          const boxId = decodeStringField(box.fields, 'id');
          if (!boxId) continue;
          if (hasExposedStorageToken(decodeStringField(box.fields, 'coverUrl'))) {
            legacyCovers.push(boxId);
          }
          const photosRes = await listFirestoreCollection(
            `rooms/${roomId}/secret_boxes/${boxId}/photos`,
            req.authToken!,
            50
          );
          if (photosRes.ok) {
            for (const ph of photosRes.documents) {
              const photoId = decodeStringField(ph.fields, 'id');
              if (photoId && hasExposedStorageToken(decodeStringField(ph.fields, 'imageUrl'))) {
                legacyPhotos.push({ boxId, photoId });
              }
            }
          }
          const songRes = await fetchFirestoreDoc(
            `rooms/${roomId}/secret_boxes/${boxId}/song/main`,
            req.authToken!
          );
          if (songRes.ok && hasExposedStorageToken(decodeStringField(songRes.fields, 'audioUrl'))) {
            legacySongs.push(boxId);
          }
        }
      }

      const owRes = await listFirestoreCollection(`rooms/${roomId}/open_when`, req.authToken!, 40);
      if (owRes.ok) {
        for (const env of owRes.documents) {
          const envId = decodeStringField(env.fields, 'id');
          if (!envId) continue;
          const contentDoc = await fetchFirestoreDoc(
            `rooms/${roomId}/open_when/${envId}/content/secret`,
            req.authToken!
          );
          if (contentDoc.ok && hasExposedStorageToken(decodeStringField(contentDoc.fields, 'imageUrl'))) {
            legacyOpenWhen.push(envId);
          }
        }
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        legacyCovers,
        legacyPhotos,
        legacySongs,
        legacyOpenWhen,
        totalExposed:
          legacyCovers.length + legacyPhotos.length + legacySongs.length + legacyOpenWhen.length,
      });
    } catch {
      res.status(502).json({ error: 'Could not complete legacy media audit.' });
    }
  }
);

// Ephemeral TURN / STUN credentials for WebRTC Voice Calls (room membership verified)
app.post('/api/turn-credentials', requireFirebaseAuth, turnLimiter, async (req: AuthedRequest, res: Response) => {
  const { roomId } = req.body ?? {};
  if (!isValidRoomCode(roomId)) {
    res.status(400).json({ error: 'Valid roomId is required.' });
    return;
  }

  try {
    const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
    if (!memberCheck.ok) {
      res.status(memberCheck.status).json({ error: memberCheck.error });
      return;
    }
  } catch {
    res.status(502).json({ error: 'Could not verify room membership.' });
    return;
  }

  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];

  const turnUrlsRaw = (process.env.TURN_SERVER_URLS || '').trim();
  const staticSecret = (process.env.TURN_STATIC_SECRET || '').trim();
  const username = (process.env.TURN_USERNAME || '').trim();
  const credential = (process.env.TURN_CREDENTIAL || '').trim();

  let turnActive = false;
  if (turnUrlsRaw) {
    const urls = turnUrlsRaw.split(',').map((u) => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      if (staticSecret) {
        const unixExpiry = Math.floor(Date.now() / 1000) + 3600;
        const tempUser = `${unixExpiry}:loveduel`;
        const tempCred = crypto.createHmac('sha1', staticSecret).update(tempUser).digest('base64');
        iceServers.push({ urls, username: tempUser, credential: tempCred });
        turnActive = true;
      } else if (username && credential) {
        iceServers.push({ urls, username, credential });
        turnActive = true;
      }
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  res.json({ iceServers, turnActive });
});

// Love AI powered by Gemini Interactions API (server-side only)
const STYLE_INSTRUCTIONS: Record<string, string> = {
  romantic: 'Warm, affectionate, poetic yet natural and grounded—never overly cheesy or cringe.',
  funny: 'Playful, witty, light-hearted Egyptian/modern romantic humor when writing in Arabic.',
  spontaneous: 'Casual, friendly, genuine, and lively like a close best friend cheering the couple on.',
  smart: 'Thoughtful, articulate, structured, insightful communication coach tone.',
};

const TASK_PROMPTS: Record<string, string> = {
  chat: '',
  suggest_questions: 'Suggest 5 creative, meaningful couple questions grouped nicely (romantic, funny, memories, dreams).',
  date_ideas: 'Suggest 4 realistic, creative, budget-varied date ideas for an engaged or dating couple.',
  love_letter: 'Write a heartfelt, tasteful romantic message the user can send to their partner right now.',
  custom_quiz: 'Create a fun 4-question mini compatibility quiz with multiple-choice options for a couple to play.',
  compatibility_report: 'Write a playful, lighthearted entertainment-only compatibility reflection based ONLY on what the user explicitly shared here. Clearly remind them it is strictly for fun and NOT a scientific relationship assessment.',
};

app.post('/api/love-ai', requireFirebaseAuth, loveAiLimiter, async (req: AuthedRequest, res: Response) => {
  const { message, history, style, taskType, language, consentedContext, roomId } = req.body ?? {};
  const userText = typeof message === 'string' ? message.trim().slice(0, 1500) : '';
  const chosenTask = typeof taskType === 'string' && TASK_PROMPTS[taskType] !== undefined ? taskType : 'chat';
  const chosenLang = language === 'en' ? 'en' : 'ar';

  if (roomId !== undefined) {
    if (!isValidRoomCode(roomId)) {
      res.status(400).json({ error: 'Invalid roomId.' });
      return;
    }
    try {
      const memberCheck = await verifyRoomMembership(roomId, req.authUid!, req.authToken!);
      if (!memberCheck.ok) {
        res.status(memberCheck.status).json({ error: memberCheck.error });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Could not verify room membership.' });
      return;
    }
  }

  if (!userText && chosenTask === 'chat') {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: chosenLang === 'en'
        ? 'Love AI is not configured on the server yet.'
        : 'خدمة Love AI غير مفعلة على الخادم حاليًا.',
    });
    return;
  }

  const chosenStyle = typeof style === 'string' && STYLE_INSTRUCTIONS[style] ? style : 'romantic';
  const langLabel = chosenLang === 'en' ? 'English' : 'Arabic (warm modern Arabic / friendly tone)';

  const systemInstruction = [
    `You are "Love AI", a private romantic companion inside the couples game LOVE DUEL.`,
    `Always respond in ${langLabel}.`,
    `Style: ${STYLE_INSTRUCTIONS[chosenStyle]}`,
    `Strict Privacy & Honesty Rules:`,
    `- Never invent personal facts about the user or their partner.`,
    `- Never claim to read minds, know secret feelings, or judge the health of a relationship scientifically.`,
    `- Only use information explicitly provided in this conversation or in the consented summary.`,
    `- Compatibility reports are strictly lighthearted entertainment.`,
    `- Keep responses clear, warm, concise, and ready to enjoy.`,
  ].join('\n');

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
        .map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          text: String(h.content).slice(0, 1000),
        }))
    : [];

  const promptParts: string[] = [];
  if (typeof consentedContext === 'string' && consentedContext.trim()) {
    promptParts.push(`Consented couple context: ${consentedContext.trim().slice(0, 400)}`);
  }
  if (safeHistory.length > 0) {
    promptParts.push(
      'Recent conversation:\n' +
        safeHistory.map((m) => `${m.role === 'user' ? 'User' : 'Love AI'}: ${m.text}`).join('\n')
    );
  }
  const taskDirective = TASK_PROMPTS[chosenTask];
  promptParts.push(taskDirective ? `${taskDirective}\n${userText}` : userText);

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: promptParts.join('\n\n'),
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const reply = interaction.output_text?.trim() || '';
    if (!reply) {
      res.status(502).json({
        error: chosenLang === 'en' ? 'Empty response from Love AI.' : 'لم يتم استلام رد من Love AI.',
      });
      return;
    }

    res.json({ reply, style: chosenStyle, taskType: chosenTask });
  } catch (err) {
    const messageText = err instanceof Error ? err.message : 'Love AI request failed';
    console.error('Love AI error:', messageText.slice(0, 160));
    res.status(500).json({
      error: chosenLang === 'en'
        ? 'Could not reach Love AI right now. Please try again.'
        : 'تعذر الاتصال بـ Love AI الآن. حاول مرة أخرى.',
    });
  }
});

// Return clean JSON 404 for unknown API paths instead of SPA HTML fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LOVE DUEL server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
