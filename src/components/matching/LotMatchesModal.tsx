import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';
import { matchBuyersForLot } from '../../services/matchingEngine';
import { BuyerMatch, HarvestLot } from '../../types/domain';
import { Modal } from '../ui/Modal';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../ui/StatusBadges';

interface LotMatchesModalProps {
  lot: HarvestLot | null;
  onClose: () => void;
}

export const LotMatchesModal: React.FC<LotMatchesModalProps> = ({
  lot,
  onClose,
}) => {
  const { users, notifyBuyerForLot } = useApp();
  const { t, translateCropName, formatDuration } = useLanguage();
  const { speak } = useVoice();
  const [notifiedIds, setNotifiedIds] = useState<Record<string, boolean>>({});

  const matches = useMemo(() => {
    if (!lot) return [];
    return matchBuyersForLot(lot, users);
  }, [lot, users]);

  if (!lot) return null;

  const handleNotify = async (match: BuyerMatch) => {
    await notifyBuyerForLot(lot.id, match);
    setNotifiedIds((prev) => ({ ...prev, [match.buyerId]: true }));
  };

  const localizedAction =
    t.harvestForm.actionsByStage[lot.freshness.stage] ??
    lot.freshness.recommendedAction;

  const readTopMatchesAloud = () => {
    if (matches.length === 0) {
      speak(t.farmer.noBuyersAvailable);
      return;
    }
    const text = matches
      .slice(0, 3)
      .map(
        (m, idx) =>
          `${idx + 1}. ${m.organizationName}, ${m.buyerLocation}, ${
            m.totalScore
          }% ${t.matches.matchScoreLabel}.`
      )
      .join(' ');
    speak(
      `${t.matches.modalTitlePrefix} — ${translateCropName(
        lot.cropName
      )}. ${text}`
    );
  };

  return (
    <Modal
      isOpen={Boolean(lot)}
      onClose={onClose}
      title={`${t.matches.modalTitlePrefix} — ${translateCropName(
        lot.cropName
      )}`}
      subtitle={`${lot.quantityKg} ${t.common.kg} • ₹${lot.pricePerKg}${t.common.perKg} • ${lot.location}`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Lot Intelligence Summary */}
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FreshnessBadge stage={lot.freshness.stage} />
              <UrgencyBadge urgency={lot.freshness.urgency} />
              <DemoSimulationPill source={resolveLotFreshnessSource(lot)} />
            </div>
            <p className="text-xs text-slate-600">{localizedAction}</p>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Clock className="h-3.5 w-3.5 text-brand-600" />
              {t.matches.estShelfLife}:{' '}
              {formatDuration(lot.freshness.estimatedShelfLifeHours)}
            </p>
          </div>
          {lot.imageUrl && (
            <img
              src={lot.imageUrl}
              alt={translateCropName(lot.cropName)}
              className="h-20 w-28 shrink-0 rounded-xl border border-slate-200 object-cover"
            />
          )}
        </div>

        {/* Honest Demo Buyer Disclaimer */}
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{t.matches.demoBuyerNotice}</span>
        </div>

        {/* Ranked Buyer List */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Sparkles className="h-4 w-4 text-brand-600" />
                {t.matches.rankedTitle}
              </h4>
              <span className="text-xs text-slate-500">
                {t.matches.weightsHint}
              </span>
            </div>
            <button
              type="button"
              onClick={readTopMatchesAloud}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-emerald-50"
            >
              <Volume2 className="h-3.5 w-3.5" />
              {t.matches.readMatchesBtn}
            </button>
          </div>

          {matches.map((m) => {
            const alreadySent = notifiedIds[m.buyerId];
            return (
              <div
                key={m.buyerId}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h5 className="text-sm font-bold text-slate-900">
                        {m.organizationName}
                      </h5>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {m.businessType}
                      </span>
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {t.common.demoBuyerPill}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span>
                        {t.matches.contactLabel}: {m.buyerName}
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {m.buyerLocation}
                      </span>
                    </p>
                  </div>

                  <div className="rounded-xl bg-brand-50 px-3 py-1.5 text-center">
                    <span className="block text-base font-extrabold text-brand-700">
                      {m.totalScore}%
                    </span>
                    <span className="block text-[10px] font-semibold uppercase text-brand-600">
                      {t.matches.matchScoreLabel}
                    </span>
                  </div>
                </div>

                {/* 5-Factor Score Pills */}
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-500">
                      {t.matches.factorCrop}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {m.breakdown.produceTypeScore}/30
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-500">
                      {t.matches.factorQty}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {m.breakdown.quantityScore}/20
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-500">
                      {t.matches.factorLocation}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {m.breakdown.locationScore}/20
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-500">
                      {t.matches.factorPrice}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {m.breakdown.priceScore}/15
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-500">
                      {t.matches.factorUrgency}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {m.breakdown.urgencyScore}/15
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="space-y-0.5 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800">
                      {t.matches.channelLabel}: {m.recommendedUse}
                    </p>
                    <p>
                      {t.matches.requiredQtyLabel}: {m.minQuantityKg}–
                      {m.maxQuantityKg} {t.common.kg} •{' '}
                      {t.matches.maxOfferedPriceLabel}: ₹{m.maxPricePerKg}
                      {t.common.perKg}
                    </p>
                    <p>{m.matchReasons.slice(0, 3).join(' • ')}</p>
                  </div>

                  <button
                    type="button"
                    disabled={alreadySent}
                    onClick={() => void handleNotify(m)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      alreadySent
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    {alreadySent ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t.matches.alertSentBtn}
                      </>
                    ) : (
                      <>
                        <BellRing className="h-3.5 w-3.5" />
                        {t.matches.sendAlertBtn}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
};
