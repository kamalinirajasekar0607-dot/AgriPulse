import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import {
  FreshnessAssessment,
  FreshnessStage,
  HarvestLot,
  OrderStatus,
  UrgencyLevel,
} from '../../types/domain';

export function resolveLotFreshnessSource(
  lot: Pick<HarvestLot, 'freshness' | 'initialAnalysis' | 'currentPrediction'>
): FreshnessAssessment['source'] {
  if (lot.freshness.source === 'ml_mobilenetv2_shelflife') {
    return 'ml_mobilenetv2_shelflife';
  }
  if (lot.initialAnalysis?.imageConfirmed && lot.currentPrediction) {
    return 'ml_mobilenetv2_shelflife';
  }
  if (
    lot.freshness.source === 'ml_shelflife_no_image' ||
    Boolean(lot.currentPrediction)
  ) {
    return 'ml_shelflife_no_image';
  }
  return 'demo_heuristic';
}

export function resolveCollectionFreshnessSource(
  lots: Array<Pick<HarvestLot, 'freshness' | 'initialAnalysis' | 'currentPrediction'>>
): FreshnessAssessment['source'] {
  let hasForecastOnly = false;
  for (const lot of lots) {
    const resolved = resolveLotFreshnessSource(lot);
    if (resolved === 'ml_mobilenetv2_shelflife') {
      return 'ml_mobilenetv2_shelflife';
    }
    if (resolved === 'ml_shelflife_no_image') {
      hasForecastOnly = true;
    }
  }
  return hasForecastOnly ? 'ml_shelflife_no_image' : 'demo_heuristic';
}

const FRESHNESS_STYLES: Record<FreshnessStage, string> = {
  Fresh: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Early Spoilage': 'bg-amber-50 text-amber-700 border-amber-200',
  Moderate: 'bg-orange-50 text-orange-700 border-orange-200',
  Severe: 'bg-rose-50 text-rose-700 border-rose-200',
};

const URGENCY_STYLES: Record<UrgencyLevel, string> = {
  Low: 'bg-slate-100 text-slate-700 border-slate-200',
  Medium: 'bg-amber-50 text-amber-700 border-amber-200',
  High: 'bg-orange-50 text-orange-700 border-orange-200',
  Critical: 'bg-rose-600 text-white border-rose-600',
};

const ORDER_STATUS_CLASSES: Record<OrderStatus, string> = {
  pending_farmer_confirmation: 'bg-amber-50 text-amber-700 border-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  in_transit: 'bg-sky-50 text-sky-700 border-sky-200',
  completed: 'bg-brand-600 text-white border-brand-600',
  declined: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const FreshnessBadge: React.FC<{ stage: FreshnessStage }> = ({
  stage,
}) => {
  const { translateFreshnessStage } = useLanguage();
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${FRESHNESS_STYLES[stage]}`}
    >
      {translateFreshnessStage(stage)}
    </span>
  );
};

export const UrgencyBadge: React.FC<{ urgency: UrgencyLevel }> = ({
  urgency,
}) => {
  const { translateUrgency, t } = useLanguage();
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${URGENCY_STYLES[urgency]}`}
    >
      {translateUrgency(urgency)} {t.status.urgencySuffix}
    </span>
  );
};

export const OrderStatusBadge: React.FC<{ status: OrderStatus }> = ({
  status,
}) => {
  const { translateOrderStatus } = useLanguage();
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_CLASSES[status]}`}
    >
      {translateOrderStatus(status)}
    </span>
  );
};

export const DemoSimulationPill: React.FC<{
  label?: string;
  source?: FreshnessAssessment['source'];
}> = ({ label, source }) => {
  const { t } = useLanguage();

  if (source === 'ml_mobilenetv2_shelflife') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
        {label ?? t.ml.pillImageAndForecast}
      </span>
    );
  }

  if (source === 'ml_shelflife_no_image') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
        <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />
        {label ?? t.ml.pillForecastOnly}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
      <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
      {label ?? t.common.demoHeuristicPill}
    </span>
  );
};
