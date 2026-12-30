import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const COMMITMENT_SECRET = process.env.COMMITMENT_SECRET || crypto.randomBytes(32).toString('hex');

// Read public Firebase projectId strictly to verify incoming Firebase ID token audience/issuer
let FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || '').trim();
if (!FIREBASE_PROJECT_ID) {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      FIREBASE_PROJECT_ID = String(parsed.projectId || '').trim();
    }
  } catch {
    FIREBASE_PROJECT_ID = '';
  }
}

// Baseline HTTP security headers (iframe-compatible: intentionally omits X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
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
  next();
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
    // Periodically prune stale buckets to keep memory bounded
    if (rateBuckets.size > 5000) {
      for (const [k, arr] of rateBuckets.entries()) {
        if (arr.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

const serverTimeLimiter = createRateLimiter('time', 60, 60_000);
const gameLimiter = createRateLimiter('game', 60, 60_000);
const turnLimiter = createRateLimiter('turn', 15, 60_000);
const loveAiLimiter = createRateLimiter('love_ai', 20, 60_000);

// Shared Gemini client (server-side only)
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeAnswer(raw: string): string {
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

function computeSimilarity(a: string, b: string): number {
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

// Health & integration readiness
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    turnConfigured: Boolean(process.env.TURN_SERVER_URLS),
  });
});

// Authoritative server clock for time-locked Our Secret countdown sync
// (Firestore Security Rules independently enforce request.time on reads/writes)
app.get('/api/server-time', serverTimeLimiter, (_req: Request, res: Response) => {
  const now = new Date();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    nowMs: now.getTime(),
    iso: now.toISOString(),
  });
});

// Cryptographic commitment hash for secret answers (before reveal)
app.post('/api/commitment', requireFirebaseAuth, gameLimiter, (req: AuthedRequest, res: Response) => {
  const { sessionId, userId, answer } = req.body ?? {};
  if (typeof sessionId !== 'string' || typeof userId !== 'string' || typeof answer !== 'string') {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  if (userId !== req.authUid) {
    res.status(403).json({ error: 'User identity mismatch.' });
    return;
  }
  const trimmed = answer.slice(0, 400);
  const digest = crypto
    .createHmac('sha256', COMMITMENT_SECRET)
    .update(`${sessionId}:${req.authUid}:${normalizeAnswer(trimmed)}`)
    .digest('hex');
  res.json({ commitment: digest });
});

// Server-side answer evaluation
app.post('/api/games/evaluate', requireFirebaseAuth, gameLimiter, (req: AuthedRequest, res: Response) => {
  const { gameType, p1Answer, p2Answer, p1Guess, p2Guess, clueText } = req.body ?? {};
  if (typeof gameType !== 'string') {
    res.status(400).json({ error: 'Missing gameType' });
    return;
  }

  let matchPercent = 0;
  let p1Points = 0;
  let p2Points = 0;

  if (gameType === 'know_each_other') {
    const p1Right = computeSimilarity(String(p1Guess || ''), String(p2Answer || ''));
    const p2Right = computeSimilarity(String(p2Guess || ''), String(p1Answer || ''));
    matchPercent = Math.round((p1Right + p2Right) / 2);
    p1Points = p1Right >= 70 ? 25 : p1Right >= 40 ? 10 : 5;
    p2Points = p2Right >= 70 ? 25 : p2Right >= 40 ? 10 : 5;
  } else if (gameType === 'guess_emoji' || gameType === 'draw_guess' || gameType === 'voice_guess') {
    const sim = computeSimilarity(String(p2Answer || ''), String(clueText || p1Answer || ''));
    matchPercent = sim;
    if (sim >= 70) {
      p1Points = 15;
      p2Points = 25;
    } else {
      p1Points = 5;
      p2Points = 10;
    }
  } else {
    matchPercent = computeSimilarity(String(p1Answer || ''), String(p2Answer || ''));
    if (matchPercent >= 80) {
      p1Points = 25;
      p2Points = 25;
    } else if (matchPercent >= 50) {
      p1Points = 15;
      p2Points = 15;
    } else {
      p1Points = 10;
      p2Points = 10;
    }
  }

  res.json({ matchPercent, p1Points, p2Points });
});

// Ephemeral TURN / STUN credentials for WebRTC Voice Calls
app.post('/api/turn-credentials', requireFirebaseAuth, turnLimiter, (_req: AuthedRequest, res: Response) => {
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
  const { message, history, style, taskType, language, consentedContext } = req.body ?? {};
  const userText = typeof message === 'string' ? message.trim().slice(0, 1500) : '';
  const chosenTask = typeof taskType === 'string' && TASK_PROMPTS[taskType] !== undefined ? taskType : 'chat';

  if (!userText && chosenTask === 'chat') {
    res.status(400).json({ error: 'Message is required' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: language === 'en'
        ? 'Love AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.'
        : 'خدمة Love AI غير مفعلة حاليًا. يرجى التأكد من إضافة GEMINI_API_KEY في إعدادات الأسرار.',
    });
    return;
  }

  const chosenStyle = typeof style === 'string' && STYLE_INSTRUCTIONS[style] ? style : 'romantic';
  const langLabel = language === 'en' ? 'English' : 'Arabic (warm modern Arabic / friendly tone)';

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
        error: language === 'en' ? 'Empty response from Love AI.' : 'لم يتم استلام رد من Love AI.',
      });
      return;
    }

    res.json({ reply, style: chosenStyle, taskType: chosenTask });
  } catch (err) {
    const messageText = err instanceof Error ? err.message : 'Love AI request failed';
    console.error('Love AI error:', messageText.slice(0, 200));
    res.status(500).json({
      error: language === 'en'
        ? 'Could not reach Love AI right now. Please try again.'
        : 'تعذر الاتصال بـ Love AI الآن. حاول مرة أخرى.',
    });
  }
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
  console.error('Failed to start server:', err);
  process.exit(1);
});
