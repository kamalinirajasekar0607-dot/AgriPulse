import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  Filter,
  IndianRupee,
  MapPin,
  Package,
  RefreshCw,
  Scale,
  Search,
  ShoppingBag,
  Sparkles,
  Sprout,
  TrendingDown,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { FreshnessTimelineModal } from '../components/harvest/FreshnessTimelineModal';
import { OrderAcceptanceModal } from '../components/orders/OrderAcceptanceModal';
import { OrdersTable } from '../components/orders/OrdersTable';
import { StatCard } from '../components/ui/StatCard';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../components/ui/StatusBadges';
import { useApp } from '../context/AppContext';
import { useLanguage } from '../context/LanguageContext';
import { useVoice } from '../context/VoiceContext';
import { matchBuyersForLot } from '../services/matchingEngine';
import { FreshnessStage, HarvestLot } from '../types/domain';

type MarketplaceSortMode =
  | 'newest'
  | 'best_match'
  | 'urgency'
  | 'lowest_price'
  | 'highest_qty';

export const BuyerDashboardPage: React.FC = () => {
  const {
    currentUser,
    isFirebaseConfigured,
    isLoading,
    isDataLoading,
    isOrdersLoading,
    hasLoadedLots,
    hasLoadedOrders,
    dataError,
    users,
    lots,
    orders,
    myNotifications,
    unreadCount,
    loginAsDemoUser,
    markNotificationRead,
    markAllNotificationsRead,
    refreshWorkspace,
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

  const [searchParams, setSearchParams] = useSearchParams();
  const [alertsTab, setAlertsTab] = useState<'all' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [minQtyFilter, setMinQtyFilter] = useState('');
  const [stageFilter, setStageFilter] = useState<FreshnessStage | 'All'>('All');
  const [sortBy, setSortBy] = useState<MarketplaceSortMode>('newest');
  const [selectedLotForOrder, setSelectedLotForOrder] =
    useState<HarvestLot | null>(null);
  const [selectedLotIdForTimeline, setSelectedLotIdForTimeline] = useState<
    string | null
  >(null);
  const [orderBanner, setOrderBanner] = useState<string | null>(null);

  const selectedLotForTimeline = useMemo(
    () => lots.find((l) => l.id === selectedLotIdForTimeline) ?? null,
    [lots, selectedLotIdForTimeline]
  );

  const visibleAlerts = useMemo(
    () =>
      alertsTab === 'unread'
        ? myNotifications.filter((n) => !n.read)
        : myNotifications,
    [alertsTab, myNotifications]
  );

  const demoBuyers = useMemo(
    () => users.filter((u) => u.role === 'buyer'),
    [users]
  );

  useEffect(() => {
    const lotParam = searchParams.get('lot');
    if (lotParam && currentUser?.role === 'buyer') {
      const target = lots.find((l) => l.id === lotParam);
      if (
        target &&
        (target.status === 'available' || target.status === 'matched') &&
        target.quantityKg > 0 &&
        target.freshness.estimatedShelfLifeHours > 0
      ) {
        setSelectedLotForOrder(target);
      }
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, lots, currentUser]);

  const rankedOpenLots = useMemo(() => {
    if (!currentUser || currentUser.role !== 'buyer') return [];
    const maxPriceNum = maxPriceFilter.trim()
      ? Number(maxPriceFilter)
      : null;
    const minQtyNum = minQtyFilter.trim() ? Number(minQtyFilter) : null;

    return lots
      .filter(
        (l) =>
          (l.status === 'available' || l.status === 'matched') &&
          l.quantityKg > 0 &&
          l.freshness.estimatedShelfLifeHours > 0
      )
      .map((lot) => {
        const match = matchBuyersForLot(lot, [currentUser])[0];
        return { lot, match };
      })
      .filter(({ lot }) => {
        const matchesStage =
          stageFilter === 'All' || lot.freshness.stage === stageFilter;
        const q = searchQuery.trim().toLowerCase();
        const loc = locationFilter.trim().toLowerCase();
        const localizedCrop = translateCropName(lot.cropName).toLowerCase();
        const matchesQuery =
          !q ||
          lot.cropName.toLowerCase().includes(q) ||
          localizedCrop.includes(q) ||
          lot.farmerName.toLowerCase().includes(q) ||
          (lot.farmerOrganization?.toLowerCase().includes(q) ?? false);
        const matchesLoc = !loc || lot.location.toLowerCase().includes(loc);
        const matchesPrice =
          maxPriceNum === null ||
          !Number.isFinite(maxPriceNum) ||
          lot.pricePerKg <= maxPriceNum;
        const matchesQty =
          minQtyNum === null ||
          !Number.isFinite(minQtyNum) ||
          lot.quantityKg >= minQtyNum;
        return (
          matchesStage &&
          matchesQuery &&
          matchesLoc &&
          matchesPrice &&
          matchesQty
        );
      })
      .sort((a, b) => {
        if (sortBy === 'best_match') {
          return (b.match?.totalScore ?? 0) - (a.match?.totalScore ?? 0);
        }
        if (sortBy === 'urgency') {
          return (
            a.lot.freshness.estimatedShelfLifeHours -
            b.lot.freshness.estimatedShelfLifeHours
          );
        }
        if (sortBy === 'lowest_price') {
          return a.lot.pricePerKg - b.lot.pricePerKg;
        }
        if (sortBy === 'highest_qty') {
          return b.lot.quantityKg - a.lot.quantityKg;
        }
        return b.lot.createdAt.localeCompare(a.lot.createdAt);
      });
  }, [
    lots,
    currentUser,
    stageFilter,
    searchQuery,
    locationFilter,
    maxPriceFilter,
    minQtyFilter,
    sortBy,
    translateCropName,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      locationFilter.trim() ||
      maxPriceFilter.trim() ||
      minQtyFilter.trim() ||
      stageFilter !== 'All'
  );

  const clearMarketplaceFilters = () => {
    setSearchQuery('');
    setLocationFilter('');
    setMaxPriceFilter('');
    setMinQtyFilter('');
    setStageFilter('All');
  };

  const myOrders = useMemo(() => {
    if (!currentUser) return [];
    return orders.filter((o) => o.buyerId === currentUser.id);
  }, [orders, currentUser]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm">
        <ShoppingBag className="mx-auto h-9 w-9 animate-pulse text-brand-600" />
        <p className="mt-3 text-sm font-bold text-slate-700">
          {t.common.loading}
        </p>
      </div>
    );
  }

  if (!currentUser || currentUser.role !== 'buyer') {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <ShoppingBag className="mx-auto h-12 w-12 text-brand-600" />
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
          {t.buyer.accessTitle}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{t.buyer.accessDesc}</p>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            to="/auth?mode=login&role=buyer"
            className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700"
          >
            {t.buyer.signInRegisterBuyer}
          </Link>
          {!isFirebaseConfigured &&
            demoBuyers.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => loginAsDemoUser(b.id)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                {t.buyer.demoPrefix} {b.organizationName || b.name}
              </button>
            ))}
        </div>
      </div>
    );
  }

  const totalSourcedKg = myOrders
    .filter((o) => o.status !== 'declined')
    .reduce((sum, o) => sum + o.quantityKg, 0);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
            {t.buyer.portalTag}
          </span>
          <h1 className="mt-0.5 text-2xl font-extrabold text-slate-900 sm:text-3xl">
            {currentUser.organizationName || currentUser.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {currentUser.buyerPreferences?.businessType ||
              t.nav.roles.buyer}{' '}
            • {currentUser.location} • {t.buyer.maxBidLabel}: ₹
            {currentUser.buyerPreferences?.maxPricePerKg ?? 50}
            {t.common.perKg}
          </p>
        </div>

        <button
          type="button"
          disabled={isDataLoading}
          onClick={() => void refreshWorkspace()}
          className="inline-flex items-center gap-2 rounded-2xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-50 disabled:opacity-60 sm:text-sm"
        >
          <RefreshCw
            className={`h-4 w-4 ${isDataLoading ? 'animate-spin' : ''}`}
          />
          {isDataLoading ? t.buyer.refreshingBtn : t.buyer.refreshMarketplaceBtn}
        </button>
      </div>

      {orderBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>{orderBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderBanner(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            {t.common.dismiss}
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t.buyer.kpiAlerts}
          value={isFirebaseConfigured && !hasLoadedLots ? '...' : unreadCount}
          subtitle={t.buyer.kpiAlertsSub}
          icon={Bell}
          tone={unreadCount > 0 ? 'rose' : 'slate'}
        />
        <StatCard
          title={t.buyer.kpiOpenLots}
          value={
            isFirebaseConfigured && !hasLoadedLots ? '...' : rankedOpenLots.length
          }
          subtitle={t.buyer.kpiOpenLotsSub}
          icon={Sparkles}
          tone="emerald"
        />
        <StatCard
          title={t.buyer.kpiOrders}
          value={isFirebaseConfigured && !hasLoadedOrders ? '...' : myOrders.length}
          subtitle={t.buyer.kpiOrdersSub}
          icon={Package}
          tone="amber"
        />
        <StatCard
          title={t.buyer.kpiSourced}
          value={
            isFirebaseConfigured && !hasLoadedOrders
              ? '...'
              : `${totalSourcedKg} ${t.common.kg}`
          }
          subtitle={t.buyer.kpiSourcedSub}
          icon={ShoppingBag}
          tone="sky"
        />
      </div>

      {/* FEATURE 1: Smart Match Alerts */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <Bell className="h-4 w-4 text-brand-600" />
              {t.buyer.alertsPanelTitle}
            </h2>
            <p className="text-xs text-slate-500">{t.buyer.alertsPanelDesc}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAlertsTab('all')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  alertsTab === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {t.buyer.allAlertsFilterLabel} ({myNotifications.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertsTab('unread')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  alertsTab === 'unread'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {t.buyer.unreadFilterLabel} ({unreadCount})
              </button>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t.notifications.markAllRead}
              </button>
            )}
          </div>
        </div>

        {visibleAlerts.length === 0 ? (
          isDataLoading || (isFirebaseConfigured && !hasLoadedLots && !dataError) ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs font-semibold text-slate-600">
              <RefreshCw className="h-4 w-4 animate-spin text-brand-600" />
              <span>{t.common.loading}</span>
            </div>
          ) : dataError && lots.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs text-rose-800">
              <span>{t.common.dataLoadFailed}</span>
              <button
                type="button"
                onClick={() => void refreshWorkspace()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-bold text-white hover:bg-rose-700"
              >
                <RefreshCw className="h-3 w-3" />
                {t.common.retry}
              </button>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-500">
              {t.buyer.noAlertsText}
            </p>
          )
        ) : (
          <div className="grid max-h-[420px] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2">
            {visibleAlerts.map((notif) => {
              const linkedLot = lots.find((l) => l.id === notif.lotId);
              const liveStage =
                linkedLot?.freshness.stage ?? notif.freshnessStage;
              const liveUrgency = linkedLot?.freshness.urgency ?? notif.urgency;
              const liveHours =
                linkedLot?.freshness.estimatedShelfLifeHours ??
                notif.estimatedShelfLifeHours;
              const liveQty = linkedLot?.quantityKg ?? notif.quantityKg;
              const livePrice = linkedLot?.pricePerKg ?? notif.pricePerKg;
              const isExpired = liveHours <= 0;
              const isSoldOut =
                !linkedLot ||
                linkedLot.quantityKg <= 0 ||
                linkedLot.status === 'completed';
              const isClosed =
                !linkedLot ||
                (linkedLot.status !== 'available' &&
                  linkedLot.status !== 'matched');
              const canAccept = Boolean(
                linkedLot && !isExpired && !isSoldOut && !isClosed
              );
              const alertSource = linkedLot
                ? resolveLotFreshnessSource(linkedLot)
                : notif.mlSource ?? 'demo_heuristic';

              return (
                <div
                  key={notif.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                    notif.read
                      ? 'border-slate-200 bg-slate-50/50'
                      : 'border-brand-200 bg-brand-50/40'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FreshnessBadge stage={liveStage} />
                        <UrgencyBadge urgency={liveUrgency} />
                        <DemoSimulationPill source={alertSource} />
                      </div>
                      <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                        {notif.matchScore}% {t.buyer.matchPctSuffix}
                      </span>
                    </div>

                    <p className="mt-2.5 text-sm font-bold text-slate-900">
                      {translateCropName(notif.cropName)} — {liveQty}{' '}
                      {t.common.kg} • ₹{livePrice}
                      {t.common.perKg}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {t.buyer.farmerLabel}: {notif.farmerName}
                      {notif.farmerOrganization
                        ? ` (${notif.farmerOrganization})`
                        : ''}{' '}
                      • {notif.location}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                      <Clock className="h-3.5 w-3.5 text-brand-600" />
                      {t.farmer.remainingLabel}: ~{formatDuration(liveHours)}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {linkedLot && (
                        <button
                          type="button"
                          onClick={() => setSelectedLotIdForTimeline(linkedLot.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                        >
                          <TrendingDown className="h-3 w-3" />
                          {t.ml.viewTimelineBtn}
                        </button>
                      )}
                      {canAccept && linkedLot ? (
                        <button
                          type="button"
                          onClick={() => {
                            void markNotificationRead(notif.id);
                            setSelectedLotForOrder(linkedLot);
                          }}
                          className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-bold text-white hover:bg-brand-700"
                        >
                          {t.buyer.acceptOrderBtn}
                        </button>
                      ) : (
                        <span className="rounded-md bg-slate-200/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                          {isExpired
                            ? t.buyer.lotExpiredLabel
                            : isSoldOut
                            ? t.buyer.lotSoldOutLabel
                            : t.buyer.lotClosedLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* FEATURE 2: Independent Crop Search & Marketplace */}
      <section className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-slate-900">
                  {t.buyer.marketplaceTitle}
                </h2>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  {t.buyer.independentBadge}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {t.buyer.marketplaceSubtitle}
              </p>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearMarketplaceFilters}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                {t.buyer.clearFiltersBtn}
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.buyer.searchPlaceholder}
                aria-label={t.buyer.searchPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="relative">
              <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                placeholder={t.buyer.locationFilterPlaceholder}
                aria-label={t.buyer.locationFilterPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="relative">
              <IndianRupee className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="number"
                min={1}
                value={maxPriceFilter}
                onChange={(e) => setMaxPriceFilter(e.target.value)}
                placeholder={t.buyer.maxPricePlaceholder}
                aria-label={t.buyer.maxPricePlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="relative">
              <Scale className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="number"
                min={1}
                value={minQtyFilter}
                onChange={(e) => setMinQtyFilter(e.target.value)}
                placeholder={t.buyer.minQtyPlaceholder}
                aria-label={t.buyer.minQtyPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
              <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <select
                value={stageFilter}
                onChange={(e) =>
                  setStageFilter(e.target.value as FreshnessStage | 'All')
                }
                aria-label={t.buyer.allStagesOption}
                className="w-full bg-transparent text-xs font-semibold text-slate-700 focus:outline-none"
              >
                <option value="All">{t.buyer.allStagesOption}</option>
                <option value="Fresh">{translateFreshnessStage('Fresh')}</option>
                <option value="Early Spoilage">
                  {translateFreshnessStage('Early Spoilage')}
                </option>
                <option value="Moderate">
                  {translateFreshnessStage('Moderate')}
                </option>
                <option value="Severe">
                  {translateFreshnessStage('Severe')}
                </option>
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>
              {isFirebaseConfigured && !hasLoadedLots
                ? t.common.loading
                : `${rankedOpenLots.length} ${t.buyer.kpiOpenLots.toLowerCase()}`}
            </span>
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <span>{t.buyer.sortLabel}</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as MarketplaceSortMode)
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-brand-600 focus:outline-none"
              >
                <option value="newest">{t.buyer.sortNewest}</option>
                <option value="best_match">{t.buyer.sortBestMatch}</option>
                <option value="urgency">{t.buyer.sortUrgency}</option>
                <option value="lowest_price">{t.buyer.sortLowestPrice}</option>
                <option value="highest_qty">{t.buyer.sortHighestQty}</option>
              </select>
            </label>
          </div>
        </div>

        {rankedOpenLots.length === 0 ? (
          isDataLoading || (isFirebaseConfigured && !hasLoadedLots && !dataError) ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-600">
              <RefreshCw className="mx-auto mb-2 h-6 w-6 animate-spin text-brand-600" />
              {t.common.loading}
            </div>
          ) : dataError && lots.length === 0 ? (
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
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              {t.buyer.noMatchingLots}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {rankedOpenLots.map(({ lot, match }) => (
              <div
                key={lot.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {lot.imageUrl ? (
                        <img
                          src={lot.imageUrl}
                          alt={translateCropName(lot.cropName)}
                          className="h-14 w-14 rounded-xl border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-emerald-50 text-brand-700">
                          <Sprout className="h-6 w-6" />
                        </div>
                      )}
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          {translateCropName(lot.cropName)}
                        </h3>
                        <p className="text-xs font-semibold text-brand-700">
                          {lot.quantityKg} {t.common.kg} • ₹{lot.pricePerKg}
                          {t.common.perKg}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={t.voice.readAloud}
                        onClick={() =>
                          speak(
                            `${translateCropName(lot.cropName)}, ${
                              lot.quantityKg
                            } ${t.common.kg}, ₹${lot.pricePerKg} ${
                              t.common.perKg
                            }, ${lot.location}. ${translateFreshnessStage(
                              lot.freshness.stage
                            )}, ${translateUrgency(lot.freshness.urgency)} ${
                              t.status.urgencySuffix
                            }.`
                          )
                        }
                        className="rounded-lg border border-slate-200 p-1.5 text-brand-700 hover:bg-emerald-50"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      {match && (
                        <span className="rounded-xl bg-brand-50 px-2.5 py-1 text-xs font-extrabold text-brand-700">
                          {match.totalScore}% {t.buyer.fitSuffix}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <FreshnessBadge stage={lot.freshness.stage} />
                    <UrgencyBadge urgency={lot.freshness.urgency} />
                    <DemoSimulationPill source={resolveLotFreshnessSource(lot)} />
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-slate-600">
                    <p className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        <strong>{t.buyer.farmerLabel}:</strong> {lot.farmerName}
                        {lot.farmerOrganization
                          ? ` (${lot.farmerOrganization})`
                          : ''}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {lot.location} • {translateStorageLabel(lot.storageCondition)}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {t.farmer.harvestedOn}: {lot.harvestDate}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {t.farmer.remainingLabel}:{' '}
                      {formatDuration(lot.freshness.estimatedShelfLifeHours)}
                      {lot.currentPrediction?.predictedScore !== undefined && (
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {lot.currentPrediction.predictedScore}/100
                        </span>
                      )}
                    </p>
                    {match && (
                      <p className="pt-1 text-[11px] text-slate-500">
                        <strong>{t.buyer.recommendedUseLabel}:</strong>{' '}
                        {match.recommendedUse}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedLotIdForTimeline(lot.id)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100"
                  >
                    <TrendingDown className="h-3.5 w-3.5" />
                    {t.ml.viewTimelineBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLotForOrder(lot)}
                    className="w-full rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-brand-700"
                  >
                    {t.buyer.acceptScheduleBtn}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* My Orders */}
      <section className="space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900">
          {t.buyer.myOrdersTitle}
        </h2>
        <OrdersTable
          orders={myOrders}
          viewerRole="buyer"
          isLoading={isOrdersLoading}
        />
      </section>

      <OrderAcceptanceModal
        lot={selectedLotForOrder}
        onClose={() => setSelectedLotForOrder(null)}
        onOrderCreated={(orderId, remainingStockKg) => {
          const stockNote =
            remainingStockKg !== undefined
              ? ` ${t.buyer.partialStockNote} (${remainingStockKg} ${t.common.kg})`
              : '';
          setOrderBanner(`${t.buyer.orderSubmittedPrefix} (#${orderId})${stockNote}`);
        }}
      />

      <FreshnessTimelineModal
        lot={selectedLotForTimeline}
        onClose={() => setSelectedLotIdForTimeline(null)}
      />
    </div>
  );
};
