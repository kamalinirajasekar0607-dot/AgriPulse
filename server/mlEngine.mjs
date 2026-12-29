import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'ml', 'artifacts');
const ONNX_MODEL_PATH = path.join(ARTIFACTS_DIR, 'freshness_mobilenetv2.onnx');
const IMAGE_METRICS_PATH = path.join(ARTIFACTS_DIR, 'image_model_metrics.json');
const SHELFLIFE_MODEL_PATH = path.join(ARTIFACTS_DIR, 'shelflife_model.json');
const SHELFLIFE_METRICS_PATH = path.join(
  ARTIFACTS_DIR,
  'shelflife_model_metrics.json'
);

const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

// Default defaults for storage conditions when farmer doesn't enter custom sensors
export const STORAGE_ENV_DEFAULTS = {
  cold_storage: { temperatureC: 4, humidityPct: 90 },
  evaporative_cooling: { temperatureC: 14, humidityPct: 86 },
  ventilated_shade: { temperatureC: 21, humidityPct: 68 },
  ambient: { temperatureC: 29, humidityPct: 56 },
};

let onnxSession = null;
let imageMetrics = null;
let shelfLifeModel = null;
let shelfLifeMetrics = null;

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export async function ensureMlModelsLoaded() {
  if (!imageMetrics) {
    imageMetrics = readJsonSafe(IMAGE_METRICS_PATH);
  }
  if (!shelfLifeMetrics) {
    shelfLifeMetrics = readJsonSafe(SHELFLIFE_METRICS_PATH);
  }
  if (!shelfLifeModel) {
    shelfLifeModel = readJsonSafe(SHELFLIFE_MODEL_PATH);
  }
  if (!onnxSession && fs.existsSync(ONNX_MODEL_PATH)) {
    onnxSession = await ort.InferenceSession.create(ONNX_MODEL_PATH);
  }

  return {
    imageModelReady: Boolean(onnxSession),
    shelfLifeModelReady: Boolean(shelfLifeModel),
    imageMetrics,
    shelfLifeMetrics,
  };
}

function softmax(logits) {
  const maxVal = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}

/**
 * Runs genuine MobileNetV2 ONNX inference on an uploaded image (Data URL or base64).
 */
export async function classifyProduceImage(imageDataUrl) {
  const state = await ensureMlModelsLoaded();
  if (!state.imageModelReady || !onnxSession) {
    throw new Error(
      'Trained MobileNetV2 ONNX model not found. Run ml/train_image_model.py first.'
    );
  }

  const base64Part = imageDataUrl.includes(',')
    ? imageDataUrl.split(',')[1]
    : imageDataUrl;
  const imgBuffer = Buffer.from(base64Part, 'base64');

  const meta = await sharp(imgBuffer).metadata();
  const { data } = await sharp(imgBuffer)
    .removeAlpha()
    .resize(224, 224, { fit: 'cover' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Convert HWC uint8 [0..255] -> NCHW float32 normalized with ImageNet stats
  const area = 224 * 224;
  const floatData = new Float32Array(3 * area);
  for (let i = 0; i < area; i += 1) {
    const r = data[i * 3] / 255.0;
    const g = data[i * 3 + 1] / 255.0;
    const b = data[i * 3 + 2] / 255.0;
    floatData[i] = (r - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    floatData[area + i] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    floatData[2 * area + i] = (b - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }

  const inputTensor = new ort.Tensor('float32', floatData, [1, 3, 224, 224]);
  const outputs = await onnxSession.run({ input: inputTensor });
  const rawLogits = Array.from(outputs.logits.data);
  const probs = softmax(rawLogits);

  const classNames = imageMetrics?.classes ?? [
    'Early_Spoilage',
    'Fresh',
    'Spoiled',
  ];

  const probabilityMap = {};
  classNames.forEach((cls, idx) => {
    probabilityMap[cls] = Number((probs[idx] ?? 0).toFixed(4));
  });

  const pFresh = probabilityMap.Fresh ?? 0;
  const pEarly = probabilityMap.Early_Spoilage ?? 0;
  const pSpoiled = probabilityMap.Spoiled ?? 0;

  let topIndex = 0;
  for (let i = 1; i < probs.length; i += 1) {
    if (probs[i] > probs[topIndex]) topIndex = i;
  }
  const predictedVisualClass = classNames[topIndex];
  const confidence = Number((probs[topIndex] ?? 0).toFixed(4));

  // Continuous initial visual condition score (0.08 to 1.0) from class probabilities
  const initialConditionScore = Number(
    Math.min(
      1.0,
      Math.max(0.08, pFresh * 0.96 + pEarly * 0.58 + pSpoiled * 0.14)
    ).toFixed(4)
  );

  // Map 3-class visual output to AgriPulse 4-stage initial visual state
  let initialStage = 'Fresh';
  if (predictedVisualClass === 'Fresh') {
    initialStage = 'Fresh';
  } else if (predictedVisualClass === 'Early_Spoilage') {
    initialStage = 'Early Spoilage';
  } else {
    initialStage = pSpoiled >= 0.78 ? 'Severe' : 'Moderate';
  }

  return {
    modelName: imageMetrics?.modelName ?? 'MobileNetV2-Freshness-CNN',
    modelVersion: imageMetrics?.modelVersion ?? '1.0.0',
    visualClass: predictedVisualClass,
    initialStage,
    confidence,
    initialConditionScore,
    imageConfirmed: true,
    probabilities: probabilityMap,
    imageMeta: {
      width: meta.width ?? 224,
      height: meta.height ?? 224,
      format: meta.format ?? 'jpeg',
    },
    analyzedAt: new Date().toISOString(),
  };
}

function evaluateTree(tree, features) {
  let node = 0;
  while (tree.childrenLeft[node] !== -1) {
    const featIdx = tree.feature[node];
    const threshold = tree.threshold[node];
    node =
      features[featIdx] <= threshold
        ? tree.childrenLeft[node]
        : tree.childrenRight[node];
  }
  return tree.value[node];
}

function evaluateForest(trees, features) {
  if (!trees || trees.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < trees.length; i += 1) {
    sum += evaluateTree(trees[i], features);
  }
  return sum / trees.length;
}

function resolveCropProfile(cropName, profiles) {
  const norm = String(cropName || '')
    .trim()
    .toLowerCase();
  if (profiles[norm]) return profiles[norm];
  const matchedKey = Object.keys(profiles).find(
    (k) => norm.includes(k) || k.includes(norm)
  );
  if (matchedKey) return profiles[matchedKey];
  // Default vegetable baseline if an unlisted crop is typed
  return {
    category: 'Produce',
    base_20c_hrs: 115,
    opt_temp_c: 12,
    opt_rh_pct: 88,
    q10: 2.2,
  };
}

export function mapScoreToStageAndUrgency(freshnessScore, remainingHours) {
  let stage = 'Fresh';
  if (freshnessScore >= 65 && remainingHours > 48) {
    stage = 'Fresh';
  } else if (freshnessScore >= 38 && remainingHours > 24) {
    stage = 'Early Spoilage';
  } else if (freshnessScore >= 16 && remainingHours > 10) {
    stage = 'Moderate';
  } else {
    stage = 'Severe';
  }

  let urgency = 'Low';
  if (stage === 'Severe' || remainingHours <= 12) urgency = 'Critical';
  else if (stage === 'Moderate' || remainingHours <= 36) urgency = 'High';
  else if (stage === 'Early Spoilage' || remainingHours <= 72) urgency = 'Medium';

  const recommendedActions = {
    Fresh:
      'Suitable for premium retail & supermarket buyers at full market price.',
    'Early Spoilage':
      'Prioritize same-day wholesale or cold-chain dispatch before quality drops.',
    Moderate:
      'Route quickly to food processors (pulp/juice/sauce) or discounted sale.',
    Severe:
      'Divert immediately to bio-compost, biogas, or approved animal-feed buyers.',
  };

  return {
    stage,
    urgency,
    recommendedAction: recommendedActions[stage],
  };
}

/**
 * Runs the trained Random Forest shelf-life & deterioration regressor for a single day.
 */
export async function predictDailyFreshness({
  cropName,
  initialConditionScore,
  storageTemperatureC,
  storageHumidityPct,
  elapsedDays,
}) {
  const state = await ensureMlModelsLoaded();
  if (!state.shelfLifeModelReady || !shelfLifeModel) {
    throw new Error(
      'Trained Shelf-Life ML model not found. Run ml/train_shelflife_model.py first.'
    );
  }

  const profile = resolveCropProfile(cropName, shelfLifeModel.cropProfiles);
  const features = [
    profile.base_20c_hrs,
    profile.opt_temp_c,
    profile.opt_rh_pct,
    profile.q10,
    Math.min(1.0, Math.max(0.05, Number(initialConditionScore))),
    Number(storageTemperatureC),
    Number(storageHumidityPct),
    Math.max(0, Number(elapsedDays)),
  ];

  const predictedScore = Number(
    Math.min(
      100,
      Math.max(0, evaluateForest(shelfLifeModel.scoreTrees, features))
    ).toFixed(1)
  );
  const estimatedRemainingHours = Math.max(
    0,
    Math.round(evaluateForest(shelfLifeModel.hoursTrees, features))
  );

  const { stage, urgency, recommendedAction } = mapScoreToStageAndUrgency(
    predictedScore,
    estimatedRemainingHours
  );

  return {
    dayNumber: Math.max(0, Math.round(elapsedDays)),
    predictedScore,
    estimatedRemainingHours,
    predictedStage: stage,
    urgency,
    recommendedAction,
    modelName: shelfLifeModel.modelName,
    modelVersion: shelfLifeModel.modelVersion,
  };
}

/**
 * Generates a day-by-day ML deterioration timeline from Day 0 through Day N
 * using the trained Shelf-Life Random Forest regressor.
 */
export async function predictFreshnessTimeline({
  cropName,
  harvestDate,
  initialConditionScore,
  storageTemperatureC,
  storageHumidityPct,
  horizonDays = 7,
  startDay = 0,
}) {
  const baseMs = new Date(`${harvestDate}T06:00:00Z`).getTime();
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const timeline = [];

  for (let d = startDay; d <= startDay + horizonDays; d += 1) {
    const point = await predictDailyFreshness({
      cropName,
      initialConditionScore,
      storageTemperatureC,
      storageHumidityPct,
      elapsedDays: d,
    });
    const dateStr = new Date(safeBaseMs + d * 86400000)
      .toISOString()
      .split('T')[0];

    timeline.push({
      ...point,
      date: dateStr,
      isImageConfirmed: false,
      predictionSource: 'ml_shelflife_forecast',
    });

    if (point.estimatedRemainingHours === 0 && d >= startDay + 2) {
      break;
    }
  }

  return timeline;
}

export async function getModelEvaluationsSummary() {
  const state = await ensureMlModelsLoaded();
  return {
    imageModelReady: state.imageModelReady,
    shelfLifeModelReady: state.shelfLifeModelReady,
    imageModel: state.imageMetrics,
    shelfLifeModel: state.shelfLifeMetrics,
  };
}
