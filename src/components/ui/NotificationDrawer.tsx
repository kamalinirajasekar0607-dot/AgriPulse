import React from 'react';
import { Bell, CheckCheck, Clock, MapPin, Volume2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';
import { FreshnessBadge, UrgencyBadge } from './StatusBadges';

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectLot?: (lotId: string) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  isOpen,
  onClose,
  onSelectLot,
}) => {
  const { lots, myNotifications, markNotificationRead, markAllNotificationsRead } =
    useApp();
  const {
    t,
    translateCropName,
    translateFreshnessStage,
    translateUrgency,
    formatDuration,
  } = useLanguage();
  const { speak } = useVoice();

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-brand-600" />
            <h3 className="text-base font-bold text-slate-900">
              {t.notifications.drawerTitle}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {myNotifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead()}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t.notifications.markAllRead}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label={t.common.close}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 scrollbar-thin">
          {myNotifications.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
              <Bell className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-600">
                {t.notifications.emptyTitle}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {t.notifications.emptyDesc}
              </p>
            </div>
          ) : (
            myNotifications.map((notif) => {
              const linkedLot = lots.find((l) => l.id === notif.lotId);
              const isExpired =
                linkedLot && linkedLot.freshness.estimatedShelfLifeHours <= 0;
              const isSoldOut =
                linkedLot &&
                (linkedLot.quantityKg <= 0 || linkedLot.status === 'completed');
              const isAvailable =
                linkedLot &&
                (linkedLot.status === 'available' ||
                  linkedLot.status === 'matched') &&
                linkedLot.quantityKg > 0 &&
                !isExpired;
              const cropLabel = translateCropName(notif.cropName);
              const displayQty = linkedLot?.quantityKg ?? notif.quantityKg;
              const displayHours =
                linkedLot?.freshness.estimatedShelfLifeHours ??
                notif.estimatedShelfLifeHours;
              const spokenSummary = `${cropLabel}, ${displayQty} ${
                t.common.kg
              }, ₹${linkedLot?.pricePerKg ?? notif.pricePerKg} ${t.common.perKg}, ${
                notif.location
              }. ${translateFreshnessStage(
                linkedLot?.freshness.stage ?? notif.freshnessStage
              )}, ${translateUrgency(
                linkedLot?.freshness.urgency ?? notif.urgency
              )} ${
                t.status.urgencySuffix
              }. ${notif.matchScore}% ${t.buyer.matchPctSuffix}.`;

              return (
                <div
                  key={notif.id}
                  className={`rounded-xl border p-4 transition ${
                    notif.read
                      ? 'border-slate-200 bg-white'
                      : 'border-brand-200 bg-brand-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <FreshnessBadge stage={notif.freshnessStage} />
                      <UrgencyBadge urgency={notif.urgency} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => speak(spokenSummary)}
                        aria-label={t.voice.readAloud}
                        className="rounded-lg border border-slate-200 bg-white p-1 text-brand-700 hover:bg-emerald-50"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                        {notif.matchScore}% {t.buyer.matchPctSuffix}
                      </span>
                    </div>
                  </div>

                  <p className="mt-2.5 text-sm font-semibold text-slate-900">
                    {cropLabel} — {displayQty} {t.common.kg} • ₹
                    {linkedLot?.pricePerKg ?? notif.pricePerKg}
                    {t.common.perKg}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{notif.message}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {notif.location}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />~
                      {formatDuration(displayHours)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    {!notif.read ? (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(notif.id)}
                        className="text-xs font-medium text-slate-500 hover:text-slate-800"
                      >
                        {t.notifications.markRead}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {t.notifications.readLabel}
                      </span>
                    )}

                    {onSelectLot && isAvailable ? (
                      <button
                        type="button"
                        onClick={() => {
                          void markNotificationRead(notif.id);
                          onSelectLot(notif.lotId);
                          onClose();
                        }}
                        className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                      >
                        {t.notifications.reviewAcceptBtn}
                      </button>
                    ) : (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                        {isExpired
                          ? t.buyer.lotExpiredLabel
                          : isSoldOut
                          ? t.buyer.lotSoldOutLabel
                          : t.buyer.lotClosedLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
