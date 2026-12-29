import {
  DailyPredictionEntry,
  FreshnessAssessment,
  InitialImageAnalysis,
  StorageCondition,
  StorageEnvironment,
} from '../types/domain';

export interface MlTimelineResponse {
  storageEnvironment: StorageEnvironment;
  currentPrediction: DailyPredictionEntry;
  dailyTimeline: DailyPredictionEntry[];
}

export interface MlModelsSummary {
  imageModelReady: boolean;
  shelfLifeModelReady: boolean;
  imageModel: {
    modelName: string;
    modelVersion: string;
    classes: string[];
    datasetSplits: { train: number; val: number; test: number };
    testAccuracy: number;
    testMacroF1: number;
  } | null;
  shelfLifeModel: {
    modelName: string;
    modelVersion: string;
    datasetSamples: number;
    supportedCrops: string[];
    metrics: {
      freshnessScore: { mae: number; rmse: number; r2: number };
      remainingShelfLifeHours: { mae: number; rmse: number; r2: number };
    };
  } | null;
  scheduler?: {
    active: boolean;
    cronExpression: string;
    lastRun: {
      ranAt: string;
      triggerSource: string;
      lotsProcessed: number;
    } | null;
    trackedLotsCount: number;
  };
}

export function fileToCompactDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        if (scale >= 1 && dataUrl.length < 180000) {
          resolve(dataUrl);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const ML_TIMEOUTS_MS = {
  models: 3000,
  timeline: 5000,
  track: 5000,
  dailyJob: 6000,
  classifyImage: 12000,
};

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function parseMlJsonResponse<T extends Record<string, unknown>>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  const isJson = contentType.includes('application/json');

  if (!res.ok) {
    if (isJson) {
      const errBody = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;
      throw new Error(errBody?.error || `${fallbackError} (${res.status})`);
    }
    throw new Error(`${fallbackError} (${res.status})`);
  }

  if (!isJson) {
    throw new Error(`${fallbackError} (non-JSON response)`);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(`${fallbackError} (invalid JSON payload)`);
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${fallbackError} (unexpected payload format)`);
  }

  return data as T;
}

export async function classifyProduceImageViaMl(
  imageDataUrl: string
): Promise<InitialImageAnalysis> {
  const res = await fetchWithTimeout(
    '/api/ml/classify-image',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl }),
    },
    ML_TIMEOUTS_MS.classifyImage
  );

  const data = await parseMlJsonResponse<Record<string, unknown>>(
    res,
    'Image ML service failed'
  );
  if (
    typeof data.initialStage !== 'string' ||
    !Number.isFinite(Number(data.initialConditionScore))
  ) {
    throw new Error('Image ML service returned an incomplete payload.');
  }

  const probs = (data.probabilities ?? {}) as Record<string, number>;
  return {
    stage: data.initialStage as InitialImageAnalysis['stage'],
    visualClass: String(data.visualClass ?? ''),
    initialConditionScore: Number(data.initialConditionScore),
    freshnessScore: Math.round(Number(data.initialConditionScore) * 100),
    confidence: Number(data.confidence ?? 0),
    probabilities: probs,
    modelName: String(data.modelName || 'MobileNetV2-Freshness-CNN'),
    modelVersion: String(data.modelVersion || '1.0.0'),
    imageConfirmed: true,
    analyzedAt: String(data.analyzedAt || new Date().toISOString()),
  };
}

export async function fetchMlTimelinePrediction(params: {
  cropName: string;
  harvestDate: string;
  storageCondition: StorageCondition;
  storageTemperatureC: number;
  storageHumidityPct: number;
  initialConditionScore: number;
  elapsedDays: number;
  horizonDays?: number;
}): Promise<MlTimelineResponse> {
  const res = await fetchWithTimeout(
    '/api/ml/timeline',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    ML_TIMEOUTS_MS.timeline
  );
  const data = await parseMlJsonResponse<Record<string, unknown>>(
    res,
    'Timeline ML service failed'
  );
  if (
    !data.currentPrediction ||
    typeof data.currentPrediction !== 'object' ||
    !Array.isArray(data.dailyTimeline)
  ) {
    throw new Error('Timeline ML service returned an incomplete payload.');
  }
  return data as unknown as MlTimelineResponse;
}

export async function syncLotWithBackendScheduler(payload: {
  lotId: string;
  farmerId: string;
  cropName: string;
  harvestDate: string;
  storageCondition: StorageCondition;
  storageTemperatureC: number;
  storageHumidityPct: number;
  initialConditionScore: number;
  initialAnalysis?: InitialImageAnalysis;
  predictionHistory?: DailyPredictionEntry[];
  status: string;
}): Promise<{
  storageEnvironment: StorageEnvironment;
  currentPrediction: DailyPredictionEntry;
  predictionHistory: DailyPredictionEntry[];
  dailyTimeline: DailyPredictionEntry[];
}> {
  const res = await fetchWithTimeout(
    '/api/ml/track-lot',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    ML_TIMEOUTS_MS.track
  );
  const data = await parseMlJsonResponse<Record<string, unknown>>(
    res,
    'Tracker sync failed'
  );
  if (
    !data.currentPrediction ||
    typeof data.currentPrediction !== 'object' ||
    !Array.isArray(data.dailyTimeline)
  ) {
    throw new Error('Tracker sync returned an incomplete payload.');
  }
  return data as unknown as {
    storageEnvironment: StorageEnvironment;
    currentPrediction: DailyPredictionEntry;
    predictionHistory: DailyPredictionEntry[];
    dailyTimeline: DailyPredictionEntry[];
  };
}

export async function runBackendDailyPredictionJob(): Promise<{
  ranAt: string;
  triggerSource: string;
  lotsProcessed: number;
  lots: Array<{
    lotId: string;
    currentPrediction: DailyPredictionEntry;
    predictionHistory: DailyPredictionEntry[];
    dailyTimeline: DailyPredictionEntry[];
  }>;
}> {
  const res = await fetchWithTimeout(
    '/api/ml/run-daily-update',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    },
    ML_TIMEOUTS_MS.dailyJob
  );
  const data = await parseMlJsonResponse<Record<string, unknown>>(
    res,
    'Daily ML job failed'
  );
  if (!Array.isArray(data.lots)) {
    throw new Error('Daily ML job returned an incomplete payload.');
  }
  return data as unknown as {
    ranAt: string;
    triggerSource: string;
    lotsProcessed: number;
    lots: Array<{
      lotId: string;
      currentPrediction: DailyPredictionEntry;
      predictionHistory: DailyPredictionEntry[];
      dailyTimeline: DailyPredictionEntry[];
    }>;
  };
}

export async function fetchMlModelsSummary(): Promise<MlModelsSummary> {
  const res = await fetchWithTimeout(
    '/api/ml/models',
    undefined,
    ML_TIMEOUTS_MS.models
  );
  const data = await parseMlJsonResponse<Record<string, unknown>>(
    res,
    'Failed to load ML metrics'
  );
  if (
    typeof data.imageModelReady !== 'boolean' ||
    typeof data.shelfLifeModelReady !== 'boolean'
  ) {
    throw new Error('ML metrics endpoint returned an incomplete payload.');
  }
  return data as unknown as MlModelsSummary;
}

export function buildMlFreshnessAssessment(params: {
  cropName: string;
  storageTemperatureC: number;
  storageHumidityPct: number;
  initialAnalysis?: InitialImageAnalysis;
  currentPrediction: DailyPredictionEntry;
  hasUploadedImage: boolean;
  imageTelemetry?: FreshnessAssessment['imageTelemetry'];
}): FreshnessAssessment {
  const {
    cropName,
    storageTemperatureC,
    storageHumidityPct,
    initialAnalysis,
    currentPrediction,
    hasUploadedImage,
    imageTelemetry,
  } = params;

  const reasoning: string[] = [];
  if (hasUploadedImage && initialAnalysis) {
    reasoning.push(
      `Image-Confirmed (${initialAnalysis.modelName}): "${initialAnalysis.visualClass}" (${Math.round(
        initialAnalysis.confidence * 100
      )}% confidence, condition score ${Math.round(
        initialAnalysis.initialConditionScore * 100
      )}/100).`
    );
  } else {
    reasoning.push(
      `No produce photo uploaded yet; shelf-life forecast assumes standard post-harvest starting condition (92/100).`
    );
  }

  reasoning.push(
    `Shelf-Life ML Model (${currentPrediction.modelName}) for "${cropName}" at ${storageTemperatureC}°C, ${storageHumidityPct}% RH, Day ${currentPrediction.dayNumber}: predicted score ${currentPrediction.predictedScore}/100.`
  );
  reasoning.push(
    `Estimated remaining shelf life: ${currentPrediction.estimatedRemainingHours} hrs → forecast stage "${currentPrediction.predictedStage}".`
  );

  return {
    stage: currentPrediction.predictedStage,
    estimatedShelfLifeHours: currentPrediction.estimatedRemainingHours,
    urgency: currentPrediction.urgency,
    source: hasUploadedImage
      ? 'ml_mobilenetv2_shelflife'
      : 'ml_shelflife_no_image',
    reasoning,
    recommendedAction: currentPrediction.recommendedAction,
    imageTelemetry,
  };
}
