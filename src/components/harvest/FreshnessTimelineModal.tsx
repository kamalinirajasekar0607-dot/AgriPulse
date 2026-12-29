import React, { useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Droplets,
  History,
  Info,
  Thermometer,
  TrendingDown,
  Volume2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';
import {
  fetchMlModelsSummary,
  MlModelsSummary,
} from '../../services/mlFreshnessClient';
import { HarvestLot, STORAGE_CONDITION_META } from '../../types/domain';
import { Modal } from '../ui/Modal';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../ui/StatusBadges';

interface FreshnessTimelineModalProps {
  lot: HarvestLot | null;
  onClose: () => void;
}

export const FreshnessTimelineModal: React.FC<FreshnessTimelineModalProps> = ({
  lot,
  onClose,
}) => {
  const {
    t,
    translateCropName,
    translateFreshnessStage,
    translateUrgency,
    formatDuration,
  } = useLanguage();
  const { speak } = useVoice();
  const [modelsSummary, setModelsSummary] = useState<MlModelsSummary | null>(
    null
  );

  useEffect(() => {
    if (!lot) return;
    let active = true;
    void fetchMlModelsSummary()
      .then((res) => {
        if (active) setModelsSummary(res);
      })
      .catch(() => {
        if (active) setModelsSummary(null);
      });
    return () => {
      active = false;
    };
  }, [lot]);

  if (!lot) return null;

  const envMeta = STORAGE_CONDITION_META[lot.storageCondition];
  const tempC = lot.storageEnvironment?.temperatureC ?? envMeta.defaultTempC;
  const humidityPct =
    lot.storageEnvironment?.humidityPct ?? envMeta.defaultHumidityPct;
  const timeline = lot.dailyTimeline ?? [];
  const history = lot.predictionHistory ?? [];

  const handleReadTimeline = () => {
    const initialPart = lot.initialAnalysis?.imageConfirmed
      ? `${t.ml.initialAnalysisHeading}: ${t.ml.imageConfirmedTag}, ${translateFreshnessStage(
          lot.initialAnalysis.stage
        )}, ${Math.round(lot.initialAnalysis.confidence * 100)}% ${
          t.ml.confidenceLabel
        }.`
      : t.ml.noInitialImageNote;

    const currentPart = `${translateCropName(
      lot.cropName
    )}: ${translateFreshnessStage(lot.freshness.stage)}, ${translateUrgency(
      lot.freshness.urgency
    )} ${t.status.urgencySuffix}, ${t.farmer.remainingLabel} ${formatDuration(
      lot.freshness.estimatedShelfLifeHours
    )}.`;

    const nextDays = timeline
      .slice(0, 4)
      .map(
        (d) =>
          `${t.ml.dayPrefix} ${d.dayNumber}: ${translateFreshnessStage(
            d.predictedStage
          )}, ${d.predictedScore}/100`
      )
      .join('. ');

    speak(`${initialPart} ${currentPart} ${nextDays}`);
  };

  return (
    <Modal
      isOpen={Boolean(lot)}
      onClose={onClose}
      title={`${t.ml.timelineModalTitle} — ${translateCropName(lot.cropName)}`}
      subtitle={t.ml.timelineModalSubtitle}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-6">
        {/* Top Summary & Voice Read Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <FreshnessBadge stage={lot.freshness.stage} />
              <UrgencyBadge urgency={lot.freshness.urgency} />
              <DemoSimulationPill source={resolveLotFreshnessSource(lot)} />
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-brand-600" />
                {t.farmer.remainingLabel}:{' '}
                {formatDuration(lot.freshness.estimatedShelfLifeHours)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Thermometer className="h-3.5 w-3.5 text-amber-600" />
                {tempC} °C
              </span>
              <span className="inline-flex items-center gap-1">
                <Droplets className="h-3.5 w-3.5 text-sky-600" />
                {humidityPct}% RH
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReadTimeline}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-brand-700 shadow-sm hover:bg-emerald-50"
          >
            <Volume2 className="h-4 w-4" />
            {t.ml.readTimelineBtn}
          </button>
        </div>

        {/* Section 1: Initial Image-Confirmed Analysis */}
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Camera className="h-4 w-4 text-emerald-700" />
              {t.ml.initialAnalysisHeading}
            </h4>
            {lot.initialAnalysis?.imageConfirmed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                <CheckCircle2 className="h-3 w-3" />
                {t.ml.imageConfirmedTag}
              </span>
            ) : (
              <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                {t.ml.forecastNotObservedTag}
              </span>
            )}
          </div>

          {lot.initialAnalysis?.imageConfirmed ? (
            <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
              {lot.imageUrl && (
                <img
                  src={lot.imageUrl}
                  alt={translateCropName(lot.cropName)}
                  className="h-24 w-28 shrink-0 rounded-xl border border-emerald-200 object-cover"
                />
              )}
              <div className="flex-1 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <FreshnessBadge stage={lot.initialAnalysis.stage} />
                  <span className="font-bold text-slate-800">
                    {t.ml.confidenceLabel}:{' '}
                    {Math.round(lot.initialAnalysis.confidence * 100)}%
                  </span>
                  <span className="font-semibold text-slate-600">
                    {t.ml.conditionScoreLabel}:{' '}
                    {lot.initialAnalysis.freshnessScore}/100
                  </span>
                </div>
                <p className="text-slate-600">
                  <strong>{lot.initialAnalysis.modelName}</strong> • Visual
                  class: <code>{lot.initialAnalysis.visualClass}</code>
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {Object.entries(lot.initialAnalysis.probabilities || {}).map(
                    ([cls, prob]) => (
                      <div
                        key={cls}
                        className="rounded-lg border border-emerald-100 bg-white px-2.5 py-1.5 text-center"
                      >
                        <span className="block text-[10px] font-semibold text-slate-500">
                          {cls}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {Math.round(prob * 100)}%
                        </span>
                      </div>
                    )
                  )}
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              {t.ml.noInitialImageNote}
            </p>
          )}
        </section>

        {/* Honest ML Forecast Disclaimer */}
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span>{t.ml.mlDisclaimer}</span>
        </div>

        {/* Section 2: Day-by-Day ML Deterioration Timeline */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <TrendingDown className="h-4 w-4 text-brand-600" />
              {t.ml.forecastTimelineHeading}
            </h4>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
              {t.ml.forecastNotObservedTag}
            </span>
          </div>

          {timeline.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
              {t.ml.noHistoryYet}
            </p>
          ) : (
            <div className="space-y-2">
              {timeline.map((entry) => {
                const isToday =
                  entry.date === new Date().toISOString().split('T')[0];
                return (
                  <div
                    key={`${entry.dayNumber}-${entry.date}`}
                    className={`rounded-xl border p-3 transition ${
                      isToday
                        ? 'border-brand-400 bg-brand-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                          {t.ml.dayPrefix} {entry.dayNumber}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          {entry.date}
                        </span>
                        <FreshnessBadge stage={entry.predictedStage} />
                        <UrgencyBadge urgency={entry.urgency} />
                      </div>

                      <div className="flex items-center gap-3 text-xs font-bold text-slate-800">
                        <span>
                          {t.ml.scoreLabel}: {entry.predictedScore}/100
                        </span>
                        <span className="text-brand-700">
                          {formatDuration(entry.estimatedRemainingHours)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          entry.predictedStage === 'Fresh'
                            ? 'bg-emerald-500'
                            : entry.predictedStage === 'Early Spoilage'
                            ? 'bg-amber-500'
                            : entry.predictedStage === 'Moderate'
                            ? 'bg-orange-500'
                            : 'bg-rose-600'
                        }`}
                        style={{
                          width: `${Math.max(
                            4,
                            Math.min(100, entry.predictedScore)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 3: Saved Prediction History in Firebase */}
        <section className="space-y-2.5">
          <h4 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <History className="h-4 w-4 text-slate-600" />
            {t.ml.predictionHistoryHeading}
          </h4>
          {history.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              {t.ml.noHistoryYet}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Stage (Forecast)</th>
                    <th className="px-3 py-2">{t.ml.scoreLabel}</th>
                    <th className="px-3 py-2">Remaining</th>
                    <th className="px-3 py-2">Trigger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {history.map((h) => (
                    <tr key={`${h.date}-${h.updatedAt}`}>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {h.date} ({t.ml.dayPrefix} {h.dayNumber})
                      </td>
                      <td className="px-3 py-2">
                        <FreshnessBadge stage={h.predictedStage} />
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-700">
                        {h.predictedScore}/100
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {formatDuration(h.estimatedRemainingHours)}
                      </td>
                      <td className="px-3 py-2 text-slate-500">
                        <code>{h.source}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Section 4: Evaluated Model Performance Transparency */}
        {modelsSummary && (
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h4 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
              <Cpu className="h-4 w-4 text-brand-600" />
              {t.ml.modelMetricsHeading}
            </h4>
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              {modelsSummary.imageModel && (
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="font-bold text-slate-900">
                    {t.ml.imageModelLabel}: {modelsSummary.imageModel.modelName}
                  </p>
                  <p className="mt-1 text-slate-600">
                    Held-out Test Accuracy:{' '}
                    <strong>
                      {(modelsSummary.imageModel.testAccuracy * 100).toFixed(2)}%
                    </strong>{' '}
                    • Macro-F1:{' '}
                    <strong>
                      {modelsSummary.imageModel.testMacroF1.toFixed(4)}
                    </strong>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Split: {modelsSummary.imageModel.datasetSplits.train} train /{' '}
                    {modelsSummary.imageModel.datasetSplits.val} val /{' '}
                    {modelsSummary.imageModel.datasetSplits.test} test
                  </p>
                </div>
              )}

              {modelsSummary.shelfLifeModel && (
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="flex items-center gap-1 font-bold text-slate-900">
                    <Activity className="h-3.5 w-3.5 text-sky-600" />
                    {t.ml.shelfLifeModelLabel}:{' '}
                    {modelsSummary.shelfLifeModel.modelName}
                  </p>
                  <p className="mt-1 text-slate-600">
                    Score R²:{' '}
                    <strong>
                      {modelsSummary.shelfLifeModel.metrics.freshnessScore.r2}
                    </strong>{' '}
                    (MAE{' '}
                    {modelsSummary.shelfLifeModel.metrics.freshnessScore.mae}) •
                    Hours R²:{' '}
                    <strong>
                      {
                        modelsSummary.shelfLifeModel.metrics
                          .remainingShelfLifeHours.r2
                      }
                    </strong>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Trained on {modelsSummary.shelfLifeModel.datasetSamples}{' '}
                    samples across{' '}
                    {modelsSummary.shelfLifeModel.supportedCrops.length}{' '}
                    fruit/vegetable profiles
                  </p>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
};
