import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Droplets,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Sprout,
  Thermometer,
  TrendingDown,
  Users,
  Volume2,
} from 'lucide-react';
import { FreshnessTimelineModal } from '../components/harvest/FreshnessTimelineModal';
import { HarvestRegistrationModal } from '../components/harvest/HarvestRegistrationModal';
import { LotMatchesModal } from '../components/matching/LotMatchesModal';
import { OrdersTable } from '../components/orders/OrdersTable';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { StatCard } from '../components/ui/StatCard';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveCollectionFreshnessSource,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../components/ui/StatusBadges';
import { useAgriBot } from '../context/AgriBotContext';
import { useApp } from '../context/AppContext';
import { useLanguage } from '../context/LanguageContext';
import { useVoice } from '../context/VoiceContext';
import { matchBuyersForLot } from '../services/matchingEngine';
import { HarvestLot } from '../types/domain';

export const FarmerDashboardPage: React.FC = () => {
  const {
    currentUser,
    isFirebaseConfigured,
    isLoading,
    isDataLoading,
    isOrdersLoading,
    hasLoadedLots,
    hasLoadedOrders,
    dataError,
    refreshWorkspace,
    users,
    lots,
    orders,
    myFarmerNotifications,
    markFarmerNotificationRead,
    loginAsDemoUser,
    updateOrderStatus,
    syncDailyPredictions,
    isSyncingPredictions,
    lastDailySyncAt,
  } = useApp();
  const {
    t,
    translateCropName,
    translateFreshnessStage,
    translateUrgency,
    translateStorageLabel,
    formatDuration,
  } = useLanguage();
  const { speak } = useVoice();
  const {
    harvestDraft,
    harvestModalTriggerId,
    clearHarvestDraft,
    announceFromBot,
  } = useAgriBot();

  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [selectedLotForMatches, setSelectedLotForMatches] =
    useState<HarvestLot | null>(null);
  const [selectedLotIdForTimeline, setSelectedLotIdForTimeline] = useState<
    string | null
  >(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const selectedLotForTimeline = useMemo(
    () => lots.find((l) => l.id === selectedLotIdForTimeline) ?? null,
    [lots, selectedLotIdForTimeline]
  );

  useEffect(() => {
    if (harvestModalTriggerId > 0) {
      setRegisterModalOpen(true);
    }
  }, [harvestModalTriggerId]);

  const demoFarmers = useMemo(
    () => users.filter((u) => u.role === 'farmer'),
    [users]
  );

  const myLots = useMemo(() => {
    if (!currentUser) return [];
    return lots.filter((l) => l.farmerId === currentUser.id);
  }, [lots, currentUser]);

  const myOrders = useMemo(() => {
    if (!currentUser) return [];
    return orders.filter((o) => o.farmerId === currentUser.id);
  }, [orders, currentUser]);

  const unreadOrderAlerts = useMemo(
    () => myFarmerNotifications.filter((n) => !n.read),
    [myFarmerNotifications]
  );

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <RefreshCw className="mx-auto h-9 w-9 animate-spin text-brand-600" />
        <p className="mt-3 text-sm font-bold text-slate-700">
          {t.common.loading}
        </p>
      </div>
    );
  }

  if (!currentUser || currentUser.role !== 'farmer') {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <Sprout className="mx-auto h-12 w-12 text-brand-600" />
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
          {t.farmer.accessTitle}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{t.farmer.accessDesc}</p>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            to="/auth?mode=login&role=farmer"
            className="rounded-xl bg-brand-600 px-5 py-3 text-sm font-bold text-white hover:bg-brand-700"
          >
            {t.farmer.signInRegisterFarmer}
          </Link>
          {!isFirebaseConfigured &&
            demoFarmers.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => loginAsDemoUser(f.id)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
              >
                {t.farmer.demoSignInPrefix} {f.name}
              </button>
            ))}
        </div>
      </div>
    );
  }

  const totalKg = myLots.reduce((sum, l) => sum + l.quantityKg, 0);
  const urgentLotsCount = myLots.filter(
    (l) =>
      l.freshness.urgency === 'High' || l.freshness.urgency === 'Critical'
  ).length;

  const pendingOrdersCount = myOrders.filter(
    (o) => o.status === 'pending_farmer_confirmation'
  ).length;

  const readDashboardSummary = () => {
    const summary = `${t.farmer.welcomePrefix} ${currentUser.name}. ${t.farmer.kpiLots}: ${myLots.length}. ${t.farmer.kpiVolume}: ${totalKg} ${t.common.kg}. ${t.farmer.kpiUrgent}: ${urgentLotsCount}. ${t.farmer.kpiPending}: ${pendingOrdersCount}. ${t.agribot.responses.nextButtonRegister}`;
    speak(summary);
  };

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
            {t.farmer.portalTag}
          </span>
          <h1 className="mt-0.5 text-2xl font-extrabold text-slate-900 sm:text-3xl">
            {t.farmer.welcomePrefix} {currentUser.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {currentUser.organizationName || t.farmer.independentGrower} •{' '}
            {currentUser.location}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isSyncingPredictions}
            onClick={() => void syncDailyPredictions(myLots)}
            className="inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-white px-4 py-3.5 text-sm font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isSyncingPredictions ? 'animate-spin' : ''}`}
            />
            {isSyncingPredictions ? t.ml.syncingBtn : t.ml.syncDailyBtn}
          </button>

          <button
            type="button"
            onClick={() => {
              clearHarvestDraft();
              setRegisterModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-2xl bg-brand-600 px-6 py-4 text-base font-extrabold text-white shadow-md transition hover:bg-brand-700 active:scale-[0.99]"
          >
            <Plus className="h-5 w-5" />
            {t.farmer.registerHarvestBtn}
          </button>
        </div>
      </div>

      {/* Simple Voice Guidance Banner for Farmers */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-sm font-extrabold text-emerald-950">
            {t.farmer.voiceAssistBannerTitle}
          </h2>
          <p className="mt-0.5 text-xs text-emerald-900 sm:text-sm">
            {t.farmer.voiceAssistBannerDesc}
          </p>
        </div>
        <button
          type="button"
          onClick={readDashboardSummary}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-emerald-800 shadow-sm ring-1 ring-emerald-200 hover:bg-emerald-100"
        >
          <Volume2 className="h-5 w-5 text-brand-600" />
          {t.farmer.readSummaryBtn}
        </button>
      </div>

      {/* Buyer Order Notifications for Farmer */}
      {unreadOrderAlerts.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-brand-200 bg-brand-50/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-brand-950">
              <Bell className="h-4 w-4 text-brand-700" />
              {t.farmer.orderNotificationsTitle} ({unreadOrderAlerts.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {unreadOrderAlerts.slice(0, 4).map((alert) => (
              <div
                key={alert.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-brand-200 bg-white p-3 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">
                    {translateCropName(alert.cropName)} — {alert.quantityKg}{' '}
                    {t.common.kg} • ₹{alert.totalAmount.toLocaleString('en-IN')}
                  </p>
                  <p className="text-slate-600">
                    {alert.buyerOrganization} ({alert.buyerName}) •{' '}
                    {alert.pickupWindow}
                  </p>
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {t.farmer.remainingAfterOrderLabel}: {alert.remainingStockKg}{' '}
                    {t.common.kg}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t.voice.readAloud}
                    onClick={() => speak(alert.message)}
                    className="rounded-lg border border-slate-200 p-1.5 text-brand-700 hover:bg-emerald-50"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                  {!alert.id.startsWith('derived-') && (
                    <button
                      type="button"
                      onClick={() => void markFarmerNotificationRead(alert.id)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t.farmer.dismissAlertBtn}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Urgent Warning Banner if any high/critical lots */}
      {urgentLotsCount > 0 && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
          <span>{t.farmer.urgentAlertTip}</span>
        </div>
      )}

      {bannerMessage && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            {t.common.dismiss}
          </button>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t.farmer.kpiLots}
          value={isFirebaseConfigured && !hasLoadedLots ? '...' : myLots.length}
          subtitle={t.farmer.kpiLotsSub}
          icon={Package}
          tone="emerald"
        />
        <StatCard
          title={t.farmer.kpiVolume}
          value={
            isFirebaseConfigured && !hasLoadedLots
              ? '...'
              : `${totalKg} ${t.common.kg}`
          }
          subtitle={t.farmer.kpiVolumeSub}
          icon={Scale}
          tone="sky"
        />
        <StatCard
          title={t.farmer.kpiUrgent}
          value={
            isFirebaseConfigured && !hasLoadedLots ? '...' : urgentLotsCount
          }
          subtitle={t.farmer.kpiUrgentSub}
          icon={AlertTriangle}
          tone={urgentLotsCount > 0 ? 'rose' : 'slate'}
        />
        <StatCard
          title={t.farmer.kpiPending}
          value={
            isFirebaseConfigured && !hasLoadedOrders ? '...' : pendingOrdersCount
          }
          subtitle={t.farmer.kpiPendingSub}
          icon={Users}
          tone={pendingOrdersCount > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* My Registered Harvest Lots */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900">
            {t.farmer.lotsSectionTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <TrendingDown className="h-3.5 w-3.5 text-emerald-700" />
              {t.ml.dailyCronBadge}
              {lastDailySyncAt ? ` (${lastDailySyncAt.slice(0, 10)})` : ''}
            </span>
            <DemoSimulationPill
              source={resolveCollectionFreshnessSource(myLots)}
            />
          </div>
        </div>

        {myLots.length === 0 ? (
          isDataLoading || (isFirebaseConfigured && !hasLoadedLots && !dataError) ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <RefreshCw className="mx-auto h-8 w-8 animate-spin text-brand-600" />
              <p className="mt-3 text-sm font-bold text-slate-700">
                {t.common.loading}
              </p>
            </div>
          ) : dataError ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-8 text-center">
              <AlertCircle className="mx-auto h-9 w-9 text-rose-600" />
              <p className="mt-3 text-sm font-bold text-rose-900">
                {t.common.dataLoadFailed}
              </p>
              <p className="mt-1 text-xs text-rose-700">{dataError}</p>
              <button
                type="button"
                onClick={() => void refreshWorkspace()}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t.common.retry}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Sprout className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-base font-bold text-slate-700">
                {t.farmer.emptyLotsTitle}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {t.farmer.emptyLotsDesc}
              </p>
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {myLots.map((lot) => {
              const topMatch = matchBuyersForLot(lot, users)[0];
              const stageAction =
                t.harvestForm.actionsByStage[lot.freshness.stage] ??
                lot.freshness.recommendedAction;

              return (
                <div
                  key={lot.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {lot.imageUrl ? (
                          <img
                            src={lot.imageUrl}
                            alt={translateCropName(lot.cropName)}
                            className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-emerald-50 text-brand-700">
                            <Sprout className="h-7 w-7" />
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-extrabold text-slate-900">
                              {translateCropName(lot.cropName)}
                            </h3>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
                              {t.status.lot[lot.status]}
                            </span>
                          </div>
                          <p className="mt-0.5 text-sm font-bold text-brand-700">
                            {lot.quantityKg} {t.common.kg} • ₹{lot.pricePerKg}
                            {t.common.perKg}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                            <MapPin className="h-3.5 w-3.5" />
                            {lot.location} • {t.farmer.harvestedOn}{' '}
                            {lot.harvestDate}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        title={t.voice.readAloud}
                        aria-label={t.voice.readAloud}
                        onClick={() =>
                          speak(
                            `${translateCropName(lot.cropName)}, ${
                              lot.quantityKg
                            } ${t.common.kg}, ₹${lot.pricePerKg} ${
                              t.common.perKg
                            }. ${translateFreshnessStage(
                              lot.freshness.stage
                            )}, ${translateUrgency(lot.freshness.urgency)} ${
                              t.status.urgencySuffix
                            }. ${t.farmer.remainingLabel}: ${formatDuration(
                              lot.freshness.estimatedShelfLifeHours
                            )}. ${stageAction}`
                          )
                        }
                        className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-brand-700 hover:bg-emerald-50"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <FreshnessBadge stage={lot.freshness.stage} />
                      <UrgencyBadge urgency={lot.freshness.urgency} />
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        <Clock className="h-3.5 w-3.5" />
                        {t.farmer.remainingLabel}:{' '}
                        {formatDuration(lot.freshness.estimatedShelfLifeHours)}
                      </span>
                      <DemoSimulationPill source={resolveLotFreshnessSource(lot)} />
                    </div>

                    {lot.initialAnalysis?.imageConfirmed && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900">
                        <Camera className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        <span className="font-bold">{t.ml.imageConfirmedTag}:</span>
                        <span>
                          {translateFreshnessStage(lot.initialAnalysis.stage)} (
                          {Math.round(lot.initialAnalysis.confidence * 100)}%)
                        </span>
                        <span className="text-emerald-700">
                          • {t.ml.scoreLabel}: {lot.initialAnalysis.freshnessScore}/100
                        </span>
                      </div>
                    )}

                    <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600 sm:text-sm">
                      <span>
                        <strong>{t.farmer.storageLabel}:</strong>{' '}
                        {translateStorageLabel(lot.storageCondition)}
                      </span>
                      {lot.storageEnvironment && (
                        <span className="inline-flex items-center gap-2 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-0.5">
                            <Thermometer className="h-3 w-3 text-emerald-700" />
                            {lot.storageEnvironment.temperatureC}°C
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <Droplets className="h-3 w-3 text-sky-700" />
                            {lot.storageEnvironment.humidityPct}%
                          </span>
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 sm:text-sm">
                      <strong>{t.farmer.guidanceLabel}:</strong> {stageAction}
                    </p>

                    {lot.dailyTimeline && lot.dailyTimeline.length > 0 && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-700">
                            <TrendingDown className="h-3.5 w-3.5 text-indigo-600" />
                            {t.ml.forecastTimelineHeading}
                          </span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {t.ml.forecastNotObservedTag}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {lot.dailyTimeline.slice(0, 3).map((d) => (
                            <div
                              key={d.dayNumber}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
                            >
                              <div className="flex items-center justify-between font-bold text-slate-700">
                                <span>
                                  {t.ml.dayPrefix} {d.dayNumber}
                                </span>
                                <span>{d.predictedScore}/100</span>
                              </div>
                              <div className="truncate text-[10px] font-medium text-slate-500">
                                {translateFreshnessStage(d.predictedStage)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    {topMatch ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                        <Sparkles className="h-4 w-4 text-brand-600" />
                        {t.farmer.topMatchLabel}: {topMatch.organizationName} (
                        {topMatch.totalScore}%)
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {t.farmer.noBuyersAvailable}
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedLotIdForTimeline(lot.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100"
                      >
                        <TrendingDown className="h-3.5 w-3.5" />
                        {t.ml.viewTimelineBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedLotForMatches(lot)}
                        className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-800 sm:text-sm"
                      >
                        {t.farmer.viewMatchesBtn}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Incoming Orders & Confirmation */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            {t.farmer.ordersSectionTitle}
          </h2>
          <p className="text-xs text-slate-500">
            {t.farmer.ordersSectionDesc}
          </p>
        </div>

        <OrdersTable
          orders={myOrders}
          viewerRole="farmer"
          isLoading={isOrdersLoading}
          onUpdateStatus={updateOrderStatus}
        />
      </section>

      {registerModalOpen && (
        <ErrorBoundary
          onReset={() => {
            setRegisterModalOpen(false);
            clearHarvestDraft();
          }}
        >
          <HarvestRegistrationModal
            isOpen={registerModalOpen}
            onClose={() => {
              setRegisterModalOpen(false);
              clearHarvestDraft();
            }}
            initialDraft={harvestDraft}
            onRegistered={({ cropName, notifiedCount, topMatch }) => {
              const msg = `${t.farmer.registeredSuccessPrefix} ${translateCropName(
                cropName
              )} (${notifiedCount} ${
                topMatch
                  ? `• ${topMatch.organizationName} ${topMatch.totalScore}%`
                  : ''
              })`;
              setBannerMessage(msg);
              announceFromBot(t.agribot.responses.harvestSuccessAnnouncement, false);
            }}
          />
        </ErrorBoundary>
      )}

      <LotMatchesModal
        lot={selectedLotForMatches}
        onClose={() => setSelectedLotForMatches(null)}
      />

      <FreshnessTimelineModal
        lot={selectedLotForTimeline}
        onClose={() => setSelectedLotIdForTimeline(null)}
      />
    </div>
  );
};
