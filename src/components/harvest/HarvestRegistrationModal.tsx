import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Droplets,
  Info,
  MapPin,
  Mic,
  Scale,
  Sparkles,
  Thermometer,
  TrendingDown,
  Upload,
  Volume2,
} from 'lucide-react';
import { VoiceHarvestDraft } from '../../context/AgriBotContext';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';
import {
  evaluateHarvestDemo,
  inspectImageOnClient,
  SUPPORTED_DEMO_CROPS,
} from '../../services/freshnessService';
import {
  buildMlFreshnessAssessment,
  classifyProduceImageViaMl,
  fetchMlTimelinePrediction,
  fileToCompactDataUrl,
} from '../../services/mlFreshnessClient';
import {
  BuyerMatch,
  DailyPredictionEntry,
  FreshnessStage,
  ImageTelemetry,
  InitialImageAnalysis,
  STORAGE_CONDITION_META,
  StorageCondition,
} from '../../types/domain';
import {
  extractCropFromSpeech,
  extractDateFromSpeech,
  extractNumberFromSpeech,
} from '../../utils/speechParsers';
import { Modal } from '../ui/Modal';
import {
  DemoSimulationPill,
  FreshnessBadge,
  UrgencyBadge,
} from '../ui/StatusBadges';
import { VoiceControls } from '../voice/VoiceControls';

type VoiceFieldTarget =
  | 'cropName'
  | 'quantityKg'
  | 'pricePerKg'
  | 'location'
  | 'harvestDate';

interface HarvestRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDraft?: VoiceHarvestDraft | null;
  onRegistered?: (summary: {
    cropName: string;
    notifiedCount: number;
    topMatch?: BuyerMatch;
  }) => void;
}

export const HarvestRegistrationModal: React.FC<
  HarvestRegistrationModalProps
> = ({ isOpen, onClose, initialDraft, onRegistered }) => {
  const { currentUser, createHarvestLot } = useApp();
  const {
    t,
    translateCropName,
    translateFreshnessStage,
    translateUrgency,
    translateStorageLabel,
    formatDuration,
  } = useLanguage();
  const { speak, clearTranscript } = useVoice();

  const today = new Date().toISOString().split('T')[0];

  const [cropName, setCropName] = useState('Tomato');
  const [quantityKg, setQuantityKg] = useState(300);
  const [pricePerKg, setPricePerKg] = useState(30);
  const [location, setLocation] = useState(
    currentUser?.location || 'Nashik, Maharashtra'
  );
  const [harvestDate, setHarvestDate] = useState(today);
  const [storageCondition, setStorageCondition] = useState<StorageCondition>(
    'evaporative_cooling'
  );
  const [storageTemperatureC, setStorageTemperatureC] = useState<number>(
    STORAGE_CONDITION_META.evaporative_cooling.defaultTempC
  );
  const [storageHumidityPct, setStorageHumidityPct] = useState<number>(
    STORAGE_CONDITION_META.evaporative_cooling.defaultHumidityPct
  );
  const [demoStageOverride, setDemoStageOverride] = useState<
    FreshnessStage | 'auto'
  >('auto');

  const [voiceTarget, setVoiceTarget] = useState<VoiceFieldTarget>('cropName');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [imageTelemetry, setImageTelemetry] = useState<
    ImageTelemetry | undefined
  >(undefined);
  const [initialAnalysis, setInitialAnalysis] = useState<
    InitialImageAnalysis | undefined
  >(undefined);
  const [mlAnalyzingImage, setMlAnalyzingImage] = useState(false);
  const [mlCurrentPrediction, setMlCurrentPrediction] = useState<
    DailyPredictionEntry | undefined
  >(undefined);
  const [mlTimeline, setMlTimeline] = useState<DailyPredictionEntry[]>([]);
  const [mlOfflineNotice, setMlOfflineNotice] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmStep(false);
      setFormError(null);
      setImageFile(null);
      setImagePreviewUrl(null);
      setImageDataUrl(undefined);
      setImageTelemetry(undefined);
      setInitialAnalysis(undefined);
      setMlCurrentPrediction(undefined);
      setMlTimeline([]);
      setMlOfflineNotice(null);
      return;
    }
    if (initialDraft) {
      if (initialDraft.cropName) setCropName(initialDraft.cropName);
      if (initialDraft.quantityKg) setQuantityKg(initialDraft.quantityKg);
      if (initialDraft.pricePerKg) setPricePerKg(initialDraft.pricePerKg);
      if (initialDraft.location) setLocation(initialDraft.location);
      if (initialDraft.harvestDate) setHarvestDate(initialDraft.harvestDate);
    } else if (currentUser?.location) {
      setLocation(currentUser.location);
    }
  }, [isOpen, initialDraft, currentUser?.location]);

  const demoAssessment = useMemo(
    () =>
      evaluateHarvestDemo({
        cropName,
        harvestDate,
        storageCondition,
        demoStageOverride,
        imageTelemetry,
      }),
    [cropName, harvestDate, storageCondition, demoStageOverride, imageTelemetry]
  );

  const elapsedDays = useMemo(() => {
    const startMs = new Date(`${harvestDate}T00:00:00`).getTime();
    const todayMs = new Date(`${today}T00:00:00`).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return 0;
    return Math.max(0, Math.round((todayMs - startMs) / (1000 * 60 * 60 * 24)));
  }, [harvestDate, today]);

  useEffect(() => {
    if (!isOpen || demoStageOverride !== 'auto') {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchMlTimelinePrediction({
          cropName,
          harvestDate,
          storageCondition,
          storageTemperatureC,
          storageHumidityPct,
          initialConditionScore: initialAnalysis?.initialConditionScore ?? 0.92,
          elapsedDays,
          horizonDays: 7,
        });
        if (!cancelled) {
          setMlCurrentPrediction(res.currentPrediction);
          setMlTimeline(Array.isArray(res.dailyTimeline) ? res.dailyTimeline : []);
          setMlOfflineNotice(null);
        }
      } catch {
        if (!cancelled) {
          setMlCurrentPrediction(undefined);
          setMlTimeline([]);
          setMlOfflineNotice(t.ml.mlBackendOfflineNote);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    cropName,
    harvestDate,
    storageCondition,
    storageTemperatureC,
    storageHumidityPct,
    initialAnalysis,
    elapsedDays,
    demoStageOverride,
    t.ml.mlBackendOfflineNote,
  ]);

  const rawAssessment = useMemo(() => {
    if (demoStageOverride === 'auto' && mlCurrentPrediction) {
      return buildMlFreshnessAssessment({
        cropName,
        storageTemperatureC,
        storageHumidityPct,
        initialAnalysis,
        currentPrediction: mlCurrentPrediction,
        hasUploadedImage: Boolean(imageFile && initialAnalysis),
        imageTelemetry,
      });
    }
    return demoAssessment;
  }, [
    demoStageOverride,
    mlCurrentPrediction,
    cropName,
    storageTemperatureC,
    storageHumidityPct,
    initialAnalysis,
    imageFile,
    imageTelemetry,
    demoAssessment,
  ]);

  // Translate assessment explanation & guidance cleanly for the active language
  const localizedAction =
    t.harvestForm.actionsByStage[rawAssessment.stage] ??
    rawAssessment.recommendedAction;

  const localizedPredictionSummary = `${t.harvestForm.predictionTitle}: ${translateFreshnessStage(
    rawAssessment.stage
  )}, ${translateUrgency(rawAssessment.urgency)} ${
    t.status.urgencySuffix
  }. ${t.harvestForm.estRemainingLabel}: ${formatDuration(
    rawAssessment.estimatedShelfLifeHours
  )}. ${localizedAction}`;

  const applySpokenValue = (spokenText: string, target: VoiceFieldTarget) => {
    if (target === 'cropName') {
      setCropName(extractCropFromSpeech(spokenText));
    } else if (target === 'quantityKg') {
      const n = extractNumberFromSpeech(spokenText);
      if (n !== null) {
        setQuantityKg(n);
      } else {
        setFormError(t.harvestForm.errValidationMissing);
        speak(t.harvestForm.errValidationMissing);
        return;
      }
    } else if (target === 'pricePerKg') {
      const n = extractNumberFromSpeech(spokenText);
      if (n !== null) {
        setPricePerKg(n);
      } else {
        setFormError(t.harvestForm.errValidationMissing);
        speak(t.harvestForm.errValidationMissing);
        return;
      }
    } else if (target === 'location') {
      setLocation(spokenText.trim());
    } else if (target === 'harvestDate') {
      const parsedDate = extractDateFromSpeech(spokenText);
      if (parsedDate) {
        setHarvestDate(parsedDate);
      } else {
        setFormError(t.harvestForm.errValidationMissing);
        speak(t.harvestForm.errValidationMissing);
        return;
      }
    }
    setFormError(null);
    clearTranscript();
  };

  const handleFileChange = async (file: File | null) => {
    setImageError(null);
    if (!file) {
      setImageFile(null);
      setImagePreviewUrl(null);
      setImageTelemetry(undefined);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setImageError(t.harvestForm.errInvalidImageType);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setImageError(t.harvestForm.errImageTooLarge);
      return;
    }

    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    setInitialAnalysis(undefined);
    setImageDataUrl(undefined);

    try {
      const telemetry = await inspectImageOnClient(file);
      setImageTelemetry(telemetry);
    } catch {
      setImageTelemetry(undefined);
    }

    setMlAnalyzingImage(true);
    try {
      const compactUrl = await fileToCompactDataUrl(file);
      setImageDataUrl(compactUrl);
      const mlResult = await classifyProduceImageViaMl(compactUrl);
      setInitialAnalysis(mlResult);
      setMlOfflineNotice(null);
    } catch {
      setInitialAnalysis(undefined);
      setMlOfflineNotice(t.ml.mlBackendOfflineNote);
    } finally {
      setMlAnalyzingImage(false);
    }
  };

  const handleReviewBeforeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (
      !cropName.trim() ||
      !Number.isFinite(quantityKg) ||
      quantityKg < 1 ||
      !Number.isFinite(pricePerKg) ||
      pricePerKg < 1 ||
      !harvestDate ||
      !location.trim()
    ) {
      setFormError(t.harvestForm.errValidationMissing);
      speak(t.harvestForm.errValidationMissing);
      return;
    }

    setConfirmStep(true);
    speak(
      `${t.harvestForm.reviewConfirmTitle}. ${translateCropName(
        cropName
      )}, ${quantityKg} ${t.common.kg}, ₹${pricePerKg} ${t.common.perKg}, ${location}.`
    );
  };

  const handleConfirmedSave = async () => {
    setSubmitting(true);
    try {
      const result = await createHarvestLot({
        cropName,
        quantityKg,
        pricePerKg,
        location,
        harvestDate,
        storageCondition,
        storageTemperatureC,
        storageHumidityPct,
        imageFile,
        imageDataUrl,
        freshness: rawAssessment,
        initialAnalysis,
        currentPrediction: demoStageOverride === 'auto' ? mlCurrentPrediction : undefined,
        dailyTimeline: demoStageOverride === 'auto' ? mlTimeline : undefined,
      });

      onRegistered?.({
        cropName: result.lot.cropName,
        notifiedCount: result.notifiedCount,
        topMatch: result.matches[0],
      });
      setConfirmStep(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const targetLabels: Record<VoiceFieldTarget, string> = {
    cropName: t.harvestForm.cropNameLabel,
    quantityKg: t.harvestForm.quantityLabel,
    pricePerKg: t.harvestForm.priceLabel,
    location: t.harvestForm.locationLabel,
    harvestDate: t.harvestForm.harvestDateLabel,
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t.harvestForm.modalTitle}
      subtitle={t.harvestForm.modalSubtitle}
      maxWidthClass="max-w-3xl"
    >
      {confirmStep ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-brand-600" />
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {t.harvestForm.reviewConfirmTitle}
                </h4>
                <p className="mt-1 text-sm text-slate-600">
                  {t.harvestForm.reviewConfirmDesc}
                </p>
              </div>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-emerald-100 bg-white p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.cropNameLabel}
                </dt>
                <dd className="font-bold text-slate-900">
                  {translateCropName(cropName)} ({cropName})
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.quantityLabel}
                </dt>
                <dd className="font-bold text-slate-900">
                  {quantityKg} {t.common.kg}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.priceLabel}
                </dt>
                <dd className="font-bold text-slate-900">
                  ₹{pricePerKg} {t.common.perKg}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.harvestDateLabel}
                </dt>
                <dd className="font-bold text-slate-900">{harvestDate}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.locationLabel}
                </dt>
                <dd className="font-bold text-slate-900">{location}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">
                  {t.harvestForm.storageLabel}
                </dt>
                <dd className="font-bold text-slate-900">
                  {translateStorageLabel(storageCondition)} ({storageTemperatureC}°C, {storageHumidityPct}%)
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <FreshnessBadge stage={rawAssessment.stage} />
              <UrgencyBadge urgency={rawAssessment.urgency} />
              <DemoSimulationPill source={rawAssessment.source} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setConfirmStep(false)}
              className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              {t.harvestForm.reviewConfirmEdit}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmedSave()}
              className="rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
            >
              {submitting
                ? t.harvestForm.submittingBtn
                : t.harvestForm.reviewConfirmYes}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleReviewBeforeSubmit} className="space-y-6">
          {/* Voice Input Assistant Bar */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                  <Mic className="h-4 w-4 text-brand-600" />
                  {t.harvestForm.voiceBarTitle}
                </h4>
                <p className="mt-0.5 text-xs text-slate-600">
                  {t.harvestForm.voiceBarHint}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600">
                {t.harvestForm.activeVoiceTargetLabel}
              </span>
              {(
                [
                  'cropName',
                  'quantityKg',
                  'pricePerKg',
                  'location',
                  'harvestDate',
                ] as VoiceFieldTarget[]
              ).map((field) => (
                <button
                  key={field}
                  type="button"
                  onClick={() => setVoiceTarget(field)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    voiceTarget === field
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {targetLabels[field].replace(' *', '')}
                </button>
              ))}
            </div>

            <div className="mt-3">
              <VoiceControls
                textToRead={`${t.harvestForm.modalTitle}. ${targetLabels[voiceTarget]}`}
                onApplyTranscript={(spoken) =>
                  applySpokenValue(spoken, voiceTarget)
                }
              />
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Crop Quick Selection */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="block text-sm font-bold text-slate-800">
                {t.harvestForm.cropNameLabel}
              </label>
              <button
                type="button"
                onClick={() => {
                  setVoiceTarget('cropName');
                  speak(t.harvestForm.cropNameLabel);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                <Volume2 className="h-3.5 w-3.5 text-brand-600" />
                {t.voice.readAloud}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {SUPPORTED_DEMO_CROPS.slice(0, 8).map((crop) => (
                <button
                  key={crop}
                  type="button"
                  onClick={() => setCropName(crop)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    cropName.toLowerCase() === crop.toLowerCase()
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {translateCropName(crop)}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={cropName}
              onChange={(e) => setCropName(e.target.value)}
              placeholder={t.harvestForm.cropNamePlaceholder}
              className="mt-2.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base focus:border-brand-600 focus:outline-none"
            />
          </div>

          {/* Quantity, Price, Harvest Date, Location */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                <Scale className="h-4 w-4 text-slate-400" />
                {t.harvestForm.quantityLabel}
              </label>
              <input
                type="number"
                required
                min={1}
                value={quantityKg}
                onChange={(e) => setQuantityKg(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-800">
                {t.harvestForm.priceLabel}
              </label>
              <input
                type="number"
                required
                min={1}
                value={pricePerKg}
                onChange={(e) => setPricePerKg(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                <Calendar className="h-4 w-4 text-slate-400" />
                {t.harvestForm.harvestDateLabel}
              </label>
              <input
                type="date"
                required
                max={today}
                value={harvestDate}
                onChange={(e) => setHarvestDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                <MapPin className="h-4 w-4 text-slate-400" />
                {t.harvestForm.locationLabel}
              </label>
              <input
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t.harvestForm.locationPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-base focus:border-brand-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Storage Condition */}
          <div>
            <label className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Thermometer className="h-4 w-4 text-slate-400" />
              {t.harvestForm.storageLabel}
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  'cold_storage',
                  'evaporative_cooling',
                  'ventilated_shade',
                  'ambient',
                ] as StorageCondition[]
              ).map((key) => {
                const copy = t.storage[key];
                const active = storageCondition === key;
                const mult =
                  key === 'cold_storage'
                    ? '×2.2'
                    : key === 'evaporative_cooling'
                    ? '×1.55'
                    : key === 'ventilated_shade'
                    ? '×1.15'
                    : '×0.7';
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStorageCondition(key);
                      setStorageTemperatureC(STORAGE_CONDITION_META[key].defaultTempC);
                      setStorageHumidityPct(STORAGE_CONDITION_META[key].defaultHumidityPct);
                    }}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      active
                        ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 sm:text-sm">
                        {copy.label}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {mult} {t.harvestForm.lifeMultiplierSuffix}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {copy.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Thermometer className="h-3.5 w-3.5 text-emerald-700" />
                  {t.ml.tempLabel}
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={48}
                    step={0.5}
                    value={storageTemperatureC}
                    onChange={(e) => setStorageTemperatureC(Number(e.target.value))}
                    className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 outline-none focus:border-brand-600"
                  />
                  <span className="text-xs font-semibold text-slate-500">°C</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Droplets className="h-3.5 w-3.5 text-sky-700" />
                  {t.ml.humidityLabel}
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={20}
                    max={100}
                    step={1}
                    value={storageHumidityPct}
                    onChange={(e) => setStorageHumidityPct(Number(e.target.value))}
                    className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 outline-none focus:border-brand-600"
                  />
                  <span className="text-xs font-semibold text-slate-500">%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Produce Image Upload */}
          <div>
            <label className="block text-sm font-bold text-slate-800">
              {t.harvestForm.imageUploadLabel}
            </label>
            <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-brand-500 hover:bg-brand-50/30">
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="mt-2 text-xs font-semibold text-slate-700">
                  {imageFile
                    ? imageFile.name
                    : t.harvestForm.imageClickUpload}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-400">
                  {t.harvestForm.imageFormatHint}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileChange(e.target.files?.[0] ?? null)
                  }
                />
              </label>

              {imagePreviewUrl ? (
                <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                  <img
                    src={imagePreviewUrl}
                    alt={cropName}
                    className="h-28 w-full rounded-lg object-cover"
                  />
                  {imageTelemetry && (
                    <p className="mt-2 text-[11px] text-slate-500">
                      {t.harvestForm.telemetryLabel}: {imageTelemetry.width}×
                      {imageTelemetry.height}px • {imageTelemetry.fileSizeKb} KB
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-400">
                  {t.harvestForm.imagePlaceholder}
                </div>
              )}
            </div>
            {imageError && (
              <p className="mt-1.5 text-xs text-rose-600">{imageError}</p>
            )}
          </div>

          {/* Transparent Demo Freshness & Shelf-Life Preview */}
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <h4 className="text-sm font-extrabold text-slate-900">
                  {t.harvestForm.predictionTitle}
                </h4>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <DemoSimulationPill source={rawAssessment.source} />
                <button
                  type="button"
                  onClick={() => speak(localizedPredictionSummary)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  {t.voice.readAloud}
                </button>
              </div>
            </div>

            {mlAnalyzingImage && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
                <Camera className="h-4 w-4 animate-pulse text-emerald-600" />
                {t.ml.analyzingImage}
              </div>
            )}

            {initialAnalysis && !mlAnalyzingImage && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                    <Camera className="h-3.5 w-3.5 text-emerald-700" />
                    {t.ml.imageConfirmedTag}: {translateFreshnessStage(initialAnalysis.stage)} ({initialAnalysis.visualClass})
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    {t.ml.confidenceLabel}: {Math.round(initialAnalysis.confidence * 100)}% •{' '}
                    {t.ml.conditionScoreLabel}: {initialAnalysis.freshnessScore}/100
                  </span>
                </div>
              </div>
            )}

            {mlOfflineNotice && demoStageOverride === 'auto' && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                {mlOfflineNotice}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <FreshnessBadge stage={rawAssessment.stage} />
              <UrgencyBadge urgency={rawAssessment.urgency} />
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-0.5 text-xs font-semibold text-slate-700">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                {t.harvestForm.estRemainingLabel}:{' '}
                {formatDuration(rawAssessment.estimatedShelfLifeHours)}
              </span>
            </div>

            {demoStageOverride === 'auto' &&
              Array.isArray(mlTimeline) &&
              mlTimeline.length > 0 && (
              <div className="mt-3 rounded-xl border border-indigo-100 bg-white p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <TrendingDown className="h-3.5 w-3.5 text-indigo-600" />
                    {t.ml.forecastTimelineHeading}
                  </span>
                  <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                    {t.ml.forecastNotObservedTag}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {mlTimeline.slice(0, 4).map((day) => (
                    <div
                      key={day.dayNumber}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-700">
                        <span>
                          {t.ml.dayPrefix} {day.dayNumber}
                        </span>
                        <span>{day.predictedScore}/100</span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600">
                        {translateFreshnessStage(day.predictedStage)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {formatDuration(day.estimatedRemainingHours)}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  {t.ml.mlDisclaimer}
                </p>
              </div>
            )}

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-indigo-100 bg-white p-3 text-xs text-slate-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
              <span>
                <strong>{t.harvestForm.routingGuidanceLabel}:</strong>{' '}
                {localizedAction}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 pt-3">
              <span className="flex items-center gap-1 text-[11px] font-medium text-indigo-900">
                <AlertTriangle className="h-3.5 w-3.5" />
                {t.harvestForm.demoOverrideLabel}
              </span>
              <select
                value={demoStageOverride}
                onChange={(e) =>
                  setDemoStageOverride(
                    e.target.value as FreshnessStage | 'auto'
                  )
                }
                className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                <option value="auto">{t.harvestForm.demoOverrideAuto}</option>
                <option value="Fresh">
                  {t.harvestForm.demoOverridePrefix}{' '}
                  {translateFreshnessStage('Fresh')}
                </option>
                <option value="Early Spoilage">
                  {t.harvestForm.demoOverridePrefix}{' '}
                  {translateFreshnessStage('Early Spoilage')}
                </option>
                <option value="Moderate">
                  {t.harvestForm.demoOverridePrefix}{' '}
                  {translateFreshnessStage('Moderate')}
                </option>
                <option value="Severe">
                  {t.harvestForm.demoOverridePrefix}{' '}
                  {translateFreshnessStage('Severe')}
                </option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-brand-700"
            >
              {t.harvestForm.submitBtn}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
