import {
  FreshnessAssessment,
  FreshnessStage,
  ImageTelemetry,
  STORAGE_CONDITION_META,
  StorageCondition,
  UrgencyLevel,
} from '../types/domain';

interface CropProfile {
  baselineAmbientHours: number;
  category: string;
}

const CROP_PROFILES: Record<string, CropProfile> = {
  tomato: { baselineAmbientHours: 96, category: 'Vegetable' },
  strawberry: { baselineAmbientHours: 48, category: 'Berry' },
  spinach: { baselineAmbientHours: 42, category: 'Leafy Green' },
  mango: { baselineAmbientHours: 120, category: 'Fruit' },
  banana: { baselineAmbientHours: 84, category: 'Fruit' },
  potato: { baselineAmbientHours: 480, category: 'Tuber' },
  onion: { baselineAmbientHours: 600, category: 'Bulb' },
  okra: { baselineAmbientHours: 60, category: 'Vegetable' },
  'bell pepper': { baselineAmbientHours: 144, category: 'Vegetable' },
  apple: { baselineAmbientHours: 360, category: 'Fruit' },
  grapes: { baselineAmbientHours: 96, category: 'Fruit' },
  cauliflower: { baselineAmbientHours: 108, category: 'Vegetable' },
};

export const SUPPORTED_DEMO_CROPS = [
  'Tomato',
  'Strawberry',
  'Spinach',
  'Mango',
  'Banana',
  'Okra',
  'Bell Pepper',
  'Cauliflower',
  'Grapes',
  'Apple',
  'Potato',
  'Onion',
];

function getCropBaselineHours(cropName: string): number {
  const normalized = cropName.trim().toLowerCase();
  const exact = CROP_PROFILES[normalized];
  if (exact) return exact.baselineAmbientHours;

  const partial = Object.entries(CROP_PROFILES).find(([key]) =>
    normalized.includes(key)
  );
  return partial ? partial[1].baselineAmbientHours : 96;
}

function deriveUrgency(
  stage: FreshnessStage,
  remainingHours: number
): UrgencyLevel {
  if (stage === 'Severe' || remainingHours <= 12) return 'Critical';
  if (stage === 'Moderate' || remainingHours <= 36) return 'High';
  if (stage === 'Early Spoilage' || remainingHours <= 72) return 'Medium';
  return 'Low';
}

function getRecommendedAction(stage: FreshnessStage): string {
  switch (stage) {
    case 'Fresh':
      return 'Suitable for premium retail & supermarket buyers at full market price.';
    case 'Early Spoilage':
      return 'Prioritize same-day wholesale or cold-chain dispatch to prevent downgrade.';
    case 'Moderate':
      return 'Route immediately to food processors, juice/sauce units, or discounted quick-sale.';
    case 'Severe':
      return 'Divert immediately to bio-compost, biogas, or approved animal-feed partners.';
  }
}

export interface DemoEvaluationInput {
  cropName: string;
  harvestDate: string; // YYYY-MM-DD
  storageCondition: StorageCondition;
  demoStageOverride?: FreshnessStage | 'auto';
  imageTelemetry?: ImageTelemetry;
}

/**
 * DEMO FRESHNESS EVALUATOR (Transparent Heuristic Simulation)
 *
 * Note for evaluation/viva: This does NOT execute a trained neural network.
 * Replace this function with a call to your TensorFlow.js / PyTorch / Cloud Vision
 * inference API once your labelled produce dataset model is deployed.
 */
export function evaluateHarvestDemo(
  input: DemoEvaluationInput
): FreshnessAssessment {
  const baselineHours = getCropBaselineHours(input.cropName);
  const storageMeta = STORAGE_CONDITION_META[input.storageCondition];
  const totalExpectedHours = Math.round(baselineHours * storageMeta.multiplier);

  const harvestMs = new Date(`${input.harvestDate}T06:00:00`).getTime();
  const nowMs = Date.now();
  const elapsedHours = Number.isFinite(harvestMs)
    ? Math.max(0, Math.round((nowMs - harvestMs) / (1000 * 60 * 60)))
    : 12;

  const rawRemaining = Math.max(4, totalExpectedHours - elapsedHours);
  const remainingRatio = rawRemaining / totalExpectedHours;

  let stage: FreshnessStage;
  let estimatedShelfLifeHours = rawRemaining;
  let source: FreshnessAssessment['source'] = 'demo_heuristic';

  if (input.demoStageOverride && input.demoStageOverride !== 'auto') {
    stage = input.demoStageOverride;
    source = 'demo_manual_override';
    if (stage === 'Fresh') {
      estimatedShelfLifeHours = Math.max(rawRemaining, Math.round(totalExpectedHours * 0.78));
    } else if (stage === 'Early Spoilage') {
      estimatedShelfLifeHours = Math.min(Math.max(rawRemaining, 36), 64);
    } else if (stage === 'Moderate') {
      estimatedShelfLifeHours = Math.min(Math.max(rawRemaining, 16), 30);
    } else {
      estimatedShelfLifeHours = Math.min(rawRemaining, 10);
    }
  } else {
    if (remainingRatio >= 0.65) {
      stage = 'Fresh';
    } else if (remainingRatio >= 0.35) {
      stage = 'Early Spoilage';
    } else if (remainingRatio >= 0.15) {
      stage = 'Moderate';
    } else {
      stage = 'Severe';
    }
  }

  const urgency = deriveUrgency(stage, estimatedShelfLifeHours);

  const reasoning: string[] = [
    `Baseline ambient shelf life for "${input.cropName || 'Produce'}": ~${baselineHours} hrs.`,
    `Storage multiplier (${storageMeta.label}): ×${storageMeta.multiplier.toFixed(2)} → ~${totalExpectedHours} hrs total window.`,
    `Elapsed time since harvest (${input.harvestDate}): ~${elapsedHours} hrs.`,
    source === 'demo_manual_override'
      ? `Demo Stage Override active ("${stage}") to demonstrate stage-specific routing.`
      : `Remaining shelf-life ratio (${Math.round(remainingRatio * 100)}%) maps to "${stage}".`,
  ];

  return {
    stage,
    estimatedShelfLifeHours,
    urgency,
    source,
    reasoning,
    recommendedAction: getRecommendedAction(stage),
    imageTelemetry: input.imageTelemetry,
  };
}

/**
 * Reads genuine image metadata and average RGB pixel channels client-side
 * using an HTML canvas so uploaded produce photos show real file telemetry
 * without fabricating ML confidence scores.
 */
export function inspectImageOnClient(file: File): Promise<ImageTelemetry> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const sampleW = Math.min(64, img.width || 64);
        const sampleH = Math.min(64, img.height || 64);
        canvas.width = sampleW;
        canvas.height = sampleH;
        const ctx = canvas.getContext('2d');
        let avgRed = 0;
        let avgGreen = 0;
        let avgBlue = 0;

        if (ctx) {
          ctx.drawImage(img, 0, 0, sampleW, sampleH);
          const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
          const pixelCount = data.length / 4;
          for (let i = 0; i < data.length; i += 4) {
            avgRed += data[i];
            avgGreen += data[i + 1];
            avgBlue += data[i + 2];
          }
          if (pixelCount > 0) {
            avgRed = Math.round(avgRed / pixelCount);
            avgGreen = Math.round(avgGreen / pixelCount);
            avgBlue = Math.round(avgBlue / pixelCount);
          }
        }

        resolve({
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
          avgRed,
          avgGreen,
          avgBlue,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function formatShelfLife(hours: number): string {
  if (hours < 24) return `${hours} hrs`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days} days`;
}
