import React, { useEffect, useState } from 'react';
import { Clock, MapPin, PackageCheck, Sprout } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { HarvestLot } from '../../types/domain';
import { Modal } from '../ui/Modal';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../ui/StatusBadges';

interface OrderAcceptanceModalProps {
  lot: HarvestLot | null;
  onClose: () => void;
  onOrderCreated?: (orderId: string, remainingStockKg?: number) => void;
}

export const OrderAcceptanceModal: React.FC<OrderAcceptanceModalProps> = ({
  lot,
  onClose,
  onOrderCreated,
}) => {
  const { lots, placeOrder } = useApp();
  const { t, translateCropName, formatDuration } = useLanguage();
  const liveLot = lot ? lots.find((l) => l.id === lot.id) ?? lot : null;

  const [quantityKg, setQuantityKg] = useState(100);
  const [pickupWindow, setPickupWindow] = useState(t.orderModal.windowToday);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (liveLot) {
      setQuantityKg(liveLot.quantityKg);
      setPickupWindow(
        liveLot.freshness.urgency === 'Critical' ||
          liveLot.freshness.urgency === 'High'
          ? t.orderModal.windowImmediate
          : t.orderModal.windowToday
      );
      setNotes('');
      setError(null);
    }
  }, [liveLot?.id]); // Reset defaults when opening a new lot

  if (!liveLot) return null;

  const isExpired = liveLot.freshness.estimatedShelfLifeHours <= 0;
  const isClosed =
    liveLot.status !== 'available' && liveLot.status !== 'matched';
  const isOutOfStock = liveLot.quantityKg <= 0;
  const cannotOrder = isExpired || isClosed || isOutOfStock;

  const safeQty = Number.isFinite(quantityKg) ? quantityKg : 0;
  const totalCost = Math.max(0, safeQty * liveLot.pricePerKg);
  const remainingAfterOrder = Math.max(
    0,
    Number((liveLot.quantityKg - safeQty).toFixed(2))
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isClosed) {
      setError(t.orderModal.errLotUnavailable);
      return;
    }
    if (isExpired) {
      setError(t.orderModal.errLotExpired);
      return;
    }
    if (isOutOfStock || !Number.isFinite(quantityKg) || quantityKg <= 0) {
      setError(t.orderModal.errInvalidQty);
      return;
    }
    if (quantityKg > liveLot.quantityKg) {
      setError(t.orderModal.errOutOfStock);
      return;
    }

    setSubmitting(true);
    try {
      const order = await placeOrder({
        lotId: liveLot.id,
        quantityKg,
        pickupWindow,
        notes: notes.trim() || undefined,
      });
      onOrderCreated?.(order.id, order.remainingStockKg);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.orderModal.errInvalidQty);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(liveLot)}
      onClose={onClose}
      title={`${t.orderModal.titlePrefix} — ${translateCropName(
        liveLot.cropName
      )}`}
      subtitle={`${t.orderModal.farmerLabel}: ${liveLot.farmerName}${
        liveLot.farmerOrganization ? ` (${liveLot.farmerOrganization})` : ''
      } • ${liveLot.location}`}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
          {liveLot.imageUrl ? (
            <img
              src={liveLot.imageUrl}
              alt={translateCropName(liveLot.cropName)}
              className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-brand-700">
              <Sprout className="h-7 w-7" />
            </div>
          )}

          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FreshnessBadge stage={liveLot.freshness.stage} />
              <UrgencyBadge urgency={liveLot.freshness.urgency} />
              <DemoSimulationPill source={resolveLotFreshnessSource(liveLot)} />
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                <Clock className="h-3.5 w-3.5" />~
                {formatDuration(liveLot.freshness.estimatedShelfLifeHours)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {t.orderModal.pickupFrom}: {liveLot.location}
              </span>
              <span className="font-bold text-slate-900">
                {t.orderModal.availableLabel}: {liveLot.quantityKg}{' '}
                {t.common.kg} @ ₹{liveLot.pricePerKg}
                {t.common.perKg}
              </span>
            </div>
          </div>
        </div>

        {cannotOrder && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
            {isExpired
              ? t.orderModal.errLotExpired
              : t.orderModal.errLotUnavailable}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="order-qty-input"
              className="block text-xs font-semibold text-slate-700"
            >
              {t.orderModal.qtyLabel}
            </label>
            <input
              id="order-qty-input"
              type="number"
              required
              min={1}
              max={Math.max(1, liveLot.quantityKg)}
              step="any"
              disabled={cannotOrder}
              value={quantityKg}
              onChange={(e) => setQuantityKg(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none disabled:bg-slate-100"
            />
            {liveLot.quantityKg > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[0.25, 0.5, 1].map((frac) => {
                  const preset = Math.max(
                    1,
                    Math.round(liveLot.quantityKg * frac)
                  );
                  return (
                    <button
                      key={frac}
                      type="button"
                      disabled={cannotOrder}
                      onClick={() => setQuantityKg(preset)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {frac === 1
                        ? `All (${liveLot.quantityKg} ${t.common.kg})`
                        : `${Math.round(frac * 100)}% (${preset} ${t.common.kg})`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="order-pickup-select"
              className="block text-xs font-semibold text-slate-700"
            >
              {t.orderModal.pickupWindowLabel}
            </label>
            <select
              id="order-pickup-select"
              value={pickupWindow}
              disabled={cannotOrder}
              onChange={(e) => setPickupWindow(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none disabled:bg-slate-100"
            >
              <option value={t.orderModal.windowImmediate}>
                {t.orderModal.windowImmediate}
              </option>
              <option value={t.orderModal.windowToday}>
                {t.orderModal.windowToday}
              </option>
              <option value={t.orderModal.windowTomorrow}>
                {t.orderModal.windowTomorrow}
              </option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="order-notes-input"
            className="block text-xs font-semibold text-slate-700"
          >
            {t.orderModal.notesLabel}
          </label>
          <textarea
            id="order-notes-input"
            rows={2}
            disabled={cannotOrder}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.orderModal.notesPlaceholder}
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none disabled:bg-slate-100"
          />
        </div>

        <div className="space-y-1 rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-brand-900">
              {t.orderModal.totalValueLabel} ({safeQty} {t.common.kg} × ₹
              {liveLot.pricePerKg})
            </span>
            <span className="text-lg font-extrabold text-brand-700">
              ₹{totalCost.toLocaleString('en-IN')}
            </span>
          </div>
          {!cannotOrder && safeQty > 0 && safeQty <= liveLot.quantityKg && (
            <p className="text-[11px] font-medium text-brand-800">
              {t.orderModal.remainingAfterOrderLabel}: {remainingAfterOrder}{' '}
              {t.common.kg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={submitting || cannotOrder}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <PackageCheck className="h-4 w-4" />
            {submitting ? t.orderModal.submittingBtn : t.orderModal.submitBtn}
          </button>
        </div>
      </form>
    </Modal>
  );
};
