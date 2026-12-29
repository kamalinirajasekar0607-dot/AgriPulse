export type UserRole = 'farmer' | 'buyer' | 'admin';

export type StorageCondition =
  | 'cold_storage'
  | 'evaporative_cooling'
  | 'ventilated_shade'
  | 'ambient';

export type FreshnessStage = 'Fresh' | 'Early Spoilage' | 'Moderate' | 'Severe';

export type UrgencyLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export type OrderStatus =
  | 'pending_farmer_confirmation'
  | 'confirmed'
  | 'in_transit'
  | 'completed'
  | 'declined';

export interface BuyerPreferences {
  preferredCrops: string[];
  minQuantityKg: number;
  maxQuantityKg: number;
  maxPricePerKg: number;
  acceptsModerateOrSevere: boolean;
  fastPickupHours: number;
  businessType: 'Retail / Supermarket' | 'Wholesale Mandi' | 'Food Processing' | 'Cold-Chain Distributor' | 'Bio-Compost / Feed';
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone: string;
  location: string;
  organizationName?: string;
  buyerPreferences?: BuyerPreferences;
  verified?: boolean;
  createdAt: string;
}

export interface ImageTelemetry {
  width: number;
  height: number;
  fileSizeKb: number;
  avgRed: number;
  avgGreen: number;
  avgBlue: number;
}

export interface StorageEnvironment {
  condition: StorageCondition;
  temperatureC: number;
  humidityPct: number;
}

export interface InitialImageAnalysis {
  stage: FreshnessStage;
  visualClass: string;
  initialConditionScore: number; // 0.0 - 1.0
  freshnessScore: number; // 0 - 100
  confidence: number; // 0.0 - 1.0
  probabilities: Record<string, number>;
  modelName: string;
  modelVersion: string;
  imageConfirmed: boolean;
  analyzedAt: string;
}

export interface DailyPredictionEntry {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  predictedStage: FreshnessStage;
  predictedScore: number; // 0 - 100
  estimatedRemainingHours: number;
  urgency: UrgencyLevel;
  recommendedAction: string;
  temperatureC: number;
  humidityPct: number;
  source:
    | 'initial_ml_forecast'
    | 'scheduled_daily_job'
    | 'startup_daily_catchup'
    | 'manual_daily_sync'
    | 'recalculated'
    | 'ml_shelflife_forecast';
  isImageConfirmed: boolean;
  modelName: string;
  modelVersion: string;
  updatedAt: string;
}

export interface FreshnessAssessment {
  stage: FreshnessStage;
  estimatedShelfLifeHours: number;
  urgency: UrgencyLevel;
  source:
    | 'ml_mobilenetv2_shelflife'
    | 'ml_shelflife_no_image'
    | 'demo_heuristic'
    | 'demo_manual_override';
  reasoning: string[];
  recommendedAction: string;
  imageTelemetry?: ImageTelemetry;
}

export interface HarvestLot {
  id: string;
  farmerId: string;
  farmerName: string;
  farmerOrganization?: string;
  cropName: string;
  quantityKg: number;
  originalQuantityKg?: number;
  pricePerKg: number;
  location: string;
  harvestDate: string; // YYYY-MM-DD
  storageCondition: StorageCondition;
  storageEnvironment?: StorageEnvironment;
  imageUrl?: string;
  imageName?: string;
  freshness: FreshnessAssessment;
  initialAnalysis?: InitialImageAnalysis;
  currentPrediction?: DailyPredictionEntry;
  predictionHistory?: DailyPredictionEntry[];
  dailyTimeline?: DailyPredictionEntry[];
  status: 'available' | 'matched' | 'ordered' | 'completed';
  createdAt: string;
}

export interface MatchScoreBreakdown {
  produceTypeScore: number; // max 30
  quantityScore: number;    // max 20
  locationScore: number;    // max 20
  priceScore: number;       // max 15
  urgencyScore: number;     // max 15
}

export interface BuyerMatch {
  buyerId: string;
  buyerName: string;
  organizationName: string;
  businessType: string;
  buyerLocation: string;
  minQuantityKg: number;
  maxQuantityKg: number;
  maxPricePerKg: number;
  totalScore: number; // 0 - 100
  breakdown: MatchScoreBreakdown;
  matchReasons: string[];
  recommendedUse: string;
}

export interface BuyerNotification {
  id: string;
  buyerId: string;
  lotId: string;
  cropName: string;
  farmerName: string;
  farmerOrganization?: string;
  quantityKg: number;
  pricePerKg: number;
  location: string;
  freshnessStage: FreshnessStage;
  urgency: UrgencyLevel;
  estimatedShelfLifeHours: number;
  mlSource?: FreshnessAssessment['source'];
  matchScore: number;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface FarmerNotification {
  id: string;
  farmerId: string;
  buyerId: string;
  buyerName: string;
  buyerOrganization: string;
  lotId: string;
  orderId: string;
  cropName: string;
  quantityKg: number;
  remainingStockKg: number;
  agreedPricePerKg: number;
  totalAmount: number;
  pickupWindow: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface HarvestOrder {
  id: string;
  lotId: string;
  cropName: string;
  farmerId: string;
  farmerName: string;
  buyerId: string;
  buyerName: string;
  buyerOrganization: string;
  quantityKg: number;
  agreedPricePerKg: number;
  totalAmount: number;
  pickupWindow: string;
  freshnessStageAtOrder: FreshnessStage;
  urgencyAtOrder: UrgencyLevel;
  status: OrderStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const STORAGE_CONDITION_META: Record<
  StorageCondition,
  {
    label: string;
    tempHint: string;
    defaultTempC: number;
    defaultHumidityPct: number;
    multiplier: number;
    description: string;
  }
> = {
  cold_storage: {
    label: 'Cold Storage (2–6 °C)',
    tempHint: '2–6 °C controlled',
    defaultTempC: 4,
    defaultHumidityPct: 90,
    multiplier: 2.2,
    description: 'Refrigerated chamber significantly slows microbial & enzymatic decay.',
  },
  evaporative_cooling: {
    label: 'Evaporative Cooling (12–16 °C)',
    tempHint: '12–16 °C cool & humid',
    defaultTempC: 14,
    defaultHumidityPct: 86,
    multiplier: 1.55,
    description: 'Zero-energy cool chamber reduces heat stress and moisture loss.',
  },
  ventilated_shade: {
    label: 'Ventilated Shade (18–24 °C)',
    tempHint: '18–24 °C shaded',
    defaultTempC: 21,
    defaultHumidityPct: 68,
    multiplier: 1.15,
    description: 'Covered crates with airflow prevent direct solar heat buildup.',
  },
  ambient: {
    label: 'Ambient / Open Air (25+ °C)',
    tempHint: '25+ °C uncooled',
    defaultTempC: 29,
    defaultHumidityPct: 56,
    multiplier: 0.7,
    description: 'High ambient heat accelerates respiration and early spoilage.',
  },
};
