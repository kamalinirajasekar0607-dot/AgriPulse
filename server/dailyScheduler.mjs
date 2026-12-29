import fs from 'node:fs';
import path from 'node:path';
import cron from 'node-cron';
import {
  predictDailyFreshness,
  predictFreshnessTimeline,
  STORAGE_ENV_DEFAULTS,
} from './mlEngine.mjs';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const TRACKED_LOTS_FILE = path.join(DATA_DIR, 'trackedLots.json');

let schedulerTask = null;
let lastSchedulerRun = null;

function ensureStoreDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadTrackedLots() {
  ensureStoreDir();
  if (!fs.existsSync(TRACKED_LOTS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(TRACKED_LOTS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTrackedLots(lots) {
  ensureStoreDir();
  fs.writeFileSync(TRACKED_LOTS_FILE, JSON.stringify(lots, null, 2), 'utf8');
}

function computeElapsedDays(harvestDate, referenceDate = new Date()) {
  const harvestMs = new Date(`${harvestDate}T06:00:00Z`).getTime();
  if (!Number.isFinite(harvestMs)) return 0;
  const diffDays = (referenceDate.getTime() - harvestMs) / 86400000;
  return Math.max(0, Math.floor(diffDays));
}

/**
 * Registers or updates a harvest lot in the backend daily-tracking store
 * and computes its Day-N prediction + 7-day ML trajectory.
 */
export async function upsertTrackedLotAndPredict(lotPayload) {
  const lots = loadTrackedLots();
  const envDefaults =
    STORAGE_ENV_DEFAULTS[lotPayload.storageCondition] ??
    STORAGE_ENV_DEFAULTS.ambient;

  const temperatureC = Number.isFinite(Number(lotPayload.storageTemperatureC))
    ? Number(lotPayload.storageTemperatureC)
    : envDefaults.temperatureC;

  const humidityPct = Number.isFinite(Number(lotPayload.storageHumidityPct))
    ? Number(lotPayload.storageHumidityPct)
    : envDefaults.humidityPct;

  const initialConditionScore = Number.isFinite(
    Number(lotPayload.initialConditionScore)
  )
    ? Number(lotPayload.initialConditionScore)
    : 0.92;

  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const elapsedDays = computeElapsedDays(lotPayload.harvestDate, now);

  const todayPrediction = await predictDailyFreshness({
    cropName: lotPayload.cropName,
    initialConditionScore,
    storageTemperatureC: temperatureC,
    storageHumidityPct: humidityPct,
    elapsedDays,
  });

  const dailyTimeline = await predictFreshnessTimeline({
    cropName: lotPayload.cropName,
    harvestDate: lotPayload.harvestDate,
    initialConditionScore,
    storageTemperatureC: temperatureC,
    storageHumidityPct: humidityPct,
    horizonDays: 7,
    startDay: 0,
  });

  const existing = lots.find((l) => l.lotId === lotPayload.lotId);
  const existingHistory = Array.isArray(existing?.predictionHistory)
    ? existing.predictionHistory
    : Array.isArray(lotPayload.predictionHistory)
    ? lotPayload.predictionHistory
    : [];

  const todayEntry = {
    date: todayStr,
    dayNumber: elapsedDays,
    predictedStage: todayPrediction.predictedStage,
    predictedScore: todayPrediction.predictedScore,
    estimatedRemainingHours: todayPrediction.estimatedRemainingHours,
    urgency: todayPrediction.urgency,
    recommendedAction: todayPrediction.recommendedAction,
    temperatureC,
    humidityPct,
    source: existing ? 'recalculated' : 'initial_ml_forecast',
    isImageConfirmed: false,
    modelName: todayPrediction.modelName,
    modelVersion: todayPrediction.modelVersion,
    updatedAt: now.toISOString(),
  };

  const mergedHistory = [
    ...existingHistory.filter((h) => h.date !== todayStr),
    todayEntry,
  ].sort((a, b) => a.date.localeCompare(b.date));

  const record = {
    lotId: lotPayload.lotId,
    farmerId: lotPayload.farmerId,
    cropName: lotPayload.cropName,
    harvestDate: lotPayload.harvestDate,
    storageCondition: lotPayload.storageCondition,
    storageEnvironment: {
      condition: lotPayload.storageCondition,
      temperatureC,
      humidityPct,
    },
    initialAnalysis:
      lotPayload.initialAnalysis ??
      existing?.initialAnalysis ?? {
        stage: todayPrediction.predictedStage,
        freshnessScore: Math.round(initialConditionScore * 100),
        initialConditionScore,
        confidence: 0,
        imageConfirmed: false,
        modelName: 'Pending-Image-Upload',
        analyzedAt: now.toISOString(),
      },
    currentPrediction: {
      ...todayEntry,
      predictionType: 'ml_daily_forecast',
    },
    predictionHistory: mergedHistory,
    dailyTimeline,
    status: lotPayload.status ?? existing?.status ?? 'available',
    lastScheduledRunAt: now.toISOString(),
  };

  const nextLots = [
    record,
    ...lots.filter((l) => l.lotId !== record.lotId),
  ];
  saveTrackedLots(nextLots);
  return record;
}

/**
 * Scheduled daily backend job: runs the trained Shelf-Life ML model for every
 * active lot in the tracker, appends today's prediction to predictionHistory,
 * and updates currentPrediction + forward dailyTimeline.
 */
export async function runDailyPredictionJob(triggerSource = 'scheduled_daily_job') {
  const lots = loadTrackedLots();
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const updatedLots = [];
  let updatedCount = 0;

  for (const lot of lots) {
    if (lot.status === 'completed') {
      updatedLots.push(lot);
      continue;
    }

    const tempC = lot.storageEnvironment?.temperatureC ?? 22;
    const rhPct = lot.storageEnvironment?.humidityPct ?? 65;
    const initCond = lot.initialAnalysis?.initialConditionScore ?? 0.9;
    const elapsedDays = computeElapsedDays(lot.harvestDate, now);

    const dailyPred = await predictDailyFreshness({
      cropName: lot.cropName,
      initialConditionScore: initCond,
      storageTemperatureC: tempC,
      storageHumidityPct: rhPct,
      elapsedDays,
    });

    const timeline = await predictFreshnessTimeline({
      cropName: lot.cropName,
      harvestDate: lot.harvestDate,
      initialConditionScore: initCond,
      storageTemperatureC: tempC,
      storageHumidityPct: rhPct,
      horizonDays: 7,
      startDay: 0,
    });

    const historyEntry = {
      date: todayStr,
      dayNumber: elapsedDays,
      predictedStage: dailyPred.predictedStage,
      predictedScore: dailyPred.predictedScore,
      estimatedRemainingHours: dailyPred.estimatedRemainingHours,
      urgency: dailyPred.urgency,
      recommendedAction: dailyPred.recommendedAction,
      temperatureC: tempC,
      humidityPct: rhPct,
      source: triggerSource,
      isImageConfirmed: false,
      modelName: dailyPred.modelName,
      modelVersion: dailyPred.modelVersion,
      updatedAt: now.toISOString(),
    };

    const nextHistory = [
      ...(lot.predictionHistory || []).filter((h) => h.date !== todayStr),
      historyEntry,
    ].sort((a, b) => a.date.localeCompare(b.date));

    updatedLots.push({
      ...lot,
      currentPrediction: {
        ...historyEntry,
        predictionType: 'ml_daily_forecast',
      },
      predictionHistory: nextHistory,
      dailyTimeline: timeline,
      lastScheduledRunAt: now.toISOString(),
    });
    updatedCount += 1;
  }

  saveTrackedLots(updatedLots);
  lastSchedulerRun = {
    ranAt: now.toISOString(),
    triggerSource,
    lotsProcessed: updatedCount,
  };

  console.log(
    `[AgriPulse Daily ML Scheduler] Processed ${updatedCount} lot(s) at ${now.toISOString()} (${triggerSource})`
  );

  return {
    ...lastSchedulerRun,
    lots: updatedLots,
  };
}

/**
 * Starts the daily cron scheduler (runs every day at 00:05 server time)
 * plus a startup catch-up check if any tracked lot hasn't been predicted today.
 */
export function startDailyFreshnessScheduler() {
  if (schedulerTask) return;

  // Daily cron at 00:05 AM
  schedulerTask = cron.schedule('5 0 * * *', () => {
    void runDailyPredictionJob('scheduled_daily_job').catch((err) => {
      console.error('[AgriPulse Daily ML Scheduler] Error:', err);
    });
  });

  // Startup catch-up for any active lot missing today's prediction
  const todayStr = new Date().toISOString().split('T')[0];
  const existing = loadTrackedLots();
  const needsCatchup = existing.some(
    (l) =>
      l.status !== 'completed' &&
      l.currentPrediction?.date !== todayStr
  );
  if (needsCatchup) {
    void runDailyPredictionJob('startup_daily_catchup').catch((err) => {
      console.error('[AgriPulse Daily ML Scheduler] Startup catchup error:', err);
    });
  }
}

export function getSchedulerStatus() {
  return {
    active: Boolean(schedulerTask),
    cronExpression: '5 0 * * * (Daily at 00:05)',
    lastRun: lastSchedulerRun,
    trackedLotsCount: loadTrackedLots().length,
  };
}
