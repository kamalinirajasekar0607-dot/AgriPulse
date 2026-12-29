import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  getSchedulerStatus,
  loadTrackedLots,
  runDailyPredictionJob,
  startDailyFreshnessScheduler,
  upsertTrackedLotAndPredict,
} from './dailyScheduler.mjs';
import {
  classifyProduceImage,
  ensureMlModelsLoaded,
  getModelEvaluationsSummary,
  predictDailyFreshness,
  predictFreshnessTimeline,
  STORAGE_ENV_DEFAULTS,
} from './mlEngine.mjs';

function loadDotEnv() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore .env read errors
  }
}

loadDotEnv();

const app = express();
const PORT = Number(process.env.TTS_PORT || 3001);
const FIREBASE_PROJECT_ID = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  ''
).trim();
const AUTHORIZED_ADMIN_EMAIL = (
  process.env.ADMIN_EMAIL ||
  process.env.VITE_ADMIN_EMAIL ||
  ''
)
  .trim()
  .toLowerCase();
const AUTHORIZED_ADMIN_UID = (
  process.env.ADMIN_UID ||
  process.env.VITE_ADMIN_UID ||
  ''
).trim();

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache = { certs: {}, expiresAt: 0 };

async function getFirebasePublicCerts() {
  const now = Date.now();
  if (now < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = await res.json();
  certCache = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

function decodeBase64Url(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(idToken) {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('FIREBASE_PROJECT_ID is not configured on backend.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token algorithm or key ID.');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, decodeBase64Url(signatureB64));
  if (!signatureValid) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token expired.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Missing Firebase user UID in token.');
  }

  return payload;
}

async function requireAuthorizedAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!token) {
    return res
      .status(401)
      .json({ authorized: false, error: 'Missing Bearer authentication token.' });
  }

  if (!AUTHORIZED_ADMIN_EMAIL && !AUTHORIZED_ADMIN_UID) {
    return res.status(403).json({
      authorized: false,
      error:
        'No authorized admin account is configured (VITE_ADMIN_EMAIL / VITE_ADMIN_UID).',
    });
  }

  try {
    const claims = await verifyFirebaseIdToken(token);
    const email =
      typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    const emailVerified = claims.email_verified === true;

    const uidMatch =
      Boolean(AUTHORIZED_ADMIN_UID) && claims.sub === AUTHORIZED_ADMIN_UID;
    const emailMatch =
      Boolean(AUTHORIZED_ADMIN_EMAIL) &&
      emailVerified &&
      email === AUTHORIZED_ADMIN_EMAIL;

    if (!uidMatch && !emailMatch) {
      return res.status(403).json({
        authorized: false,
        error: 'Forbidden: account is not authorized for administrator access.',
      });
    }

    req.adminUser = { uid: claims.sub, email: claims.email || '' };
    return next();
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Token verification failed.';
    return res.status(401).json({ authorized: false, error: message });
  }
}

const VOICE_MAP = {
  en: { locale: 'en-US', voice: 'en-US-AriaNeural' },
  ta: { locale: 'ta-IN', voice: 'ta-IN-PallaviNeural' },
  te: { locale: 'te-IN', voice: 'te-IN-ShrutiNeural' },
  ml: { locale: 'ml-IN', voice: 'ml-IN-SobhanaNeural' },
  hi: { locale: 'hi-IN', voice: 'hi-IN-SwaraNeural' },
};

const MAX_TEXT_LENGTH = 1200;

app.use(express.json({ limit: '8mb' }));

app.get('/api/health', async (_req, res) => {
  const mlState = await ensureMlModelsLoaded().catch(() => ({
    imageModelReady: false,
    shelfLifeModelReady: false,
  }));
  res.json({
    ok: true,
    service: 'agripulse-tts-and-ml-server',
    supportedLanguages: Object.keys(VOICE_MAP),
    voices: VOICE_MAP,
    ml: {
      imageModelReady: mlState.imageModelReady,
      shelfLifeModelReady: mlState.shelfLifeModelReady,
      scheduler: getSchedulerStatus(),
    },
  });
});

app.get('/api/ml/models', async (_req, res) => {
  try {
    const summary = await getModelEvaluationsSummary();
    res.json({ ...summary, scheduler: getSchedulerStatus() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load ML metadata.',
    });
  }
});

app.post('/api/ml/classify-image', async (req, res) => {
  try {
    const imageDataUrl =
      typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
    if (!imageDataUrl) {
      return res.status(400).json({ error: 'Missing imageDataUrl payload.' });
    }
    const analysis = await classifyProduceImage(imageDataUrl);
    return res.json(analysis);
  } catch (err) {
    return res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'MobileNetV2 image classification failed.',
    });
  }
});

app.post('/api/ml/timeline', async (req, res) => {
  try {
    const {
      cropName,
      harvestDate,
      storageCondition = 'ambient',
      storageTemperatureC,
      storageHumidityPct,
      initialConditionScore = 0.92,
      elapsedDays = 0,
      horizonDays = 7,
    } = req.body || {};

    if (!cropName || !harvestDate) {
      return res
        .status(400)
        .json({ error: 'cropName and harvestDate are required.' });
    }

    const envDefaults =
      STORAGE_ENV_DEFAULTS[storageCondition] ?? STORAGE_ENV_DEFAULTS.ambient;
    const tempC = Number.isFinite(Number(storageTemperatureC))
      ? Number(storageTemperatureC)
      : envDefaults.temperatureC;
    const rhPct = Number.isFinite(Number(storageHumidityPct))
      ? Number(storageHumidityPct)
      : envDefaults.humidityPct;

    const current = await predictDailyFreshness({
      cropName,
      initialConditionScore: Number(initialConditionScore),
      storageTemperatureC: tempC,
      storageHumidityPct: rhPct,
      elapsedDays: Number(elapsedDays),
    });

    const dailyTimeline = await predictFreshnessTimeline({
      cropName,
      harvestDate,
      initialConditionScore: Number(initialConditionScore),
      storageTemperatureC: tempC,
      storageHumidityPct: rhPct,
      horizonDays: Number(horizonDays),
      startDay: 0,
    });

    return res.json({
      storageEnvironment: {
        condition: storageCondition,
        temperatureC: tempC,
        humidityPct: rhPct,
      },
      currentPrediction: {
        ...current,
        date: new Date().toISOString().split('T')[0],
        isImageConfirmed: false,
        predictionType: 'ml_daily_forecast',
        updatedAt: new Date().toISOString(),
      },
      dailyTimeline,
    });
  } catch (err) {
    return res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Shelf-life prediction failed.',
    });
  }
});

app.post('/api/ml/track-lot', async (req, res) => {
  try {
    const lotPayload = req.body;
    if (!lotPayload?.lotId || !lotPayload?.cropName || !lotPayload?.harvestDate) {
      return res.status(400).json({
        error: 'lotId, cropName, and harvestDate are required.',
      });
    }
    const record = await upsertTrackedLotAndPredict(lotPayload);
    return res.json(record);
  } catch (err) {
    return res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Failed to register lot with ML tracker.',
    });
  }
});

app.get('/api/ml/lots/:farmerId', (req, res) => {
  const { farmerId } = req.params;
  const all = loadTrackedLots();
  const filtered =
    farmerId === 'all' ? all : all.filter((l) => l.farmerId === farmerId);
  res.json({ lots: filtered, scheduler: getSchedulerStatus() });
});

app.post('/api/ml/run-daily-update', async (_req, res) => {
  try {
    const result = await runDailyPredictionJob('manual_daily_sync');
    res.json({ ...result, scheduler: getSchedulerStatus() });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Daily prediction update failed.',
    });
  }
});

app.get('/api/admin/verify', requireAuthorizedAdmin, (req, res) => {
  res.json({
    authorized: true,
    role: 'admin',
    uid: req.adminUser.uid,
    email: req.adminUser.email,
  });
});

app.post('/api/tts', async (req, res) => {
  const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
  const rawLang =
    typeof req.body?.language === 'string'
      ? req.body.language.trim().toLowerCase()
      : '';

  const text = rawText.trim().slice(0, MAX_TEXT_LENGTH);
  if (!text) {
    return res.status(400).json({ error: 'Missing or empty "text" field.' });
  }

  // Strictly match requested language — never fall back to English for other languages
  const voiceConfig = VOICE_MAP[rawLang];
  if (!voiceConfig) {
    return res.status(400).json({
      error: `Unsupported language "${rawLang}". Expected one of: ${Object.keys(VOICE_MAP).join(', ')}.`,
    });
  }

  let tts = null;
  let audioStream = null;
  let aborted = false;

  const onClientDisconnect = () => {
    if (res.writableFinished) return;
    aborted = true;
    if (audioStream && typeof audioStream.destroy === 'function') {
      audioStream.destroy();
    }
    if (tts) {
      try {
        tts.close();
      } catch {
        // Ignore close errors
      }
    }
  };

  res.on('close', onClientDisconnect);

  try {
    tts = new MsEdgeTTS({
      connectionTimeoutMs: 10000,
      synthesisTimeoutMs: 25000,
    });

    await tts.setMetadata(
      voiceConfig.voice,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { voiceLocale: voiceConfig.locale }
    );

    const result = tts.toStream(text);
    audioStream = result.audioStream;

    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', resolve);
      audioStream.on('close', resolve);
      audioStream.on('error', reject);
    });

    if (aborted || res.writableEnded) return;

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length === 0) {
      return res
        .status(502)
        .json({ error: 'TTS service returned empty audio stream.' });
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audioBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-TTS-Voice', voiceConfig.voice);
    res.setHeader('X-TTS-Locale', voiceConfig.locale);
    return res.status(200).send(audioBuffer);
  } catch (error) {
    if (!aborted && !res.headersSent) {
      const message =
        error instanceof Error ? error.message : 'TTS synthesis failed.';
      return res.status(502).json({ error: message });
    }
  } finally {
    res.off('close', onClientDisconnect);
    if (tts) {
      try {
        tts.close();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[AgriPulse Server] Express API listening on http://127.0.0.1:${PORT}`
  );
  void ensureMlModelsLoaded()
    .then((state) => {
      console.log(
        `[AgriPulse ML] Image CNN ready=${state.imageModelReady}, Shelf-Life RF ready=${state.shelfLifeModelReady}`
      );
      startDailyFreshnessScheduler();
    })
    .catch((err) => {
      console.error('[AgriPulse ML] Initialization warning:', err);
    });
});
