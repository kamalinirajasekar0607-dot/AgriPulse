import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Lock,
  Package,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { OrdersTable } from '../components/orders/OrdersTable';
import { StatCard } from '../components/ui/StatCard';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveCollectionFreshnessSource,
  resolveLotFreshnessSource,
  UrgencyBadge,
} from '../components/ui/StatusBadges';
import { useApp } from '../context/AppContext';
import { useLanguage } from '../context/LanguageContext';
import { verifyAdminWithBackend } from '../services/dataService';
import { FreshnessStage } from '../types/domain';

const STAGES: FreshnessStage[] = [
  'Fresh',
  'Early Spoilage',
  'Moderate',
  'Severe',
];

export const AdminDashboardPage: React.FC = () => {
  const {
    isFirebaseConfigured,
    currentUser,
    isAuthorizedAdmin,
    users,
    lots,
    orders,
    notifications,
    toggleUserVerified,
    resetDemoData,
  } = useApp();
  const { t, translateCropName, formatDuration } = useLanguage();

  const [backendStatus, setBackendStatus] = useState<
    'idle' | 'checking' | 'verified' | 'denied'
  >(isFirebaseConfigured ? 'checking' : 'verified');
  const [backendError, setBackendError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkBackendAdmin() {
      if (!isFirebaseConfigured) {
        setBackendStatus('verified');
        return;
      }
      if (!currentUser || !isAuthorizedAdmin) {
        setBackendStatus('denied');
        return;
      }
      setBackendStatus('checking');
      setBackendError(null);
      const res = await verifyAdminWithBackend();
      if (!active) return;
      if (res.authorized) {
        setBackendStatus('verified');
      } else {
        setBackendStatus('denied');
        setBackendError(res.error || null);
      }
    }
    void checkBackendAdmin();
    return () => {
      active = false;
    };
  }, [isFirebaseConfigured, currentUser, isAuthorizedAdmin]);

  if (!currentUser || !isAuthorizedAdmin) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <Lock className="mx-auto h-12 w-12 text-rose-600" />
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
          {t.admin.unauthorizedTitle}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {t.admin.unauthorizedDesc}
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
        >
          {t.admin.backHomeBtn}
        </Link>
      </div>
    );
  }

  if (isFirebaseConfigured && backendStatus === 'checking') {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <ShieldCheck className="mx-auto h-10 w-10 animate-pulse text-brand-600" />
        <p className="mt-3 text-sm font-semibold text-slate-700">
          {t.admin.verifyingAccess}
        </p>
      </div>
    );
  }

  if (isFirebaseConfigured && backendStatus !== 'verified') {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <Lock className="mx-auto h-12 w-12 text-rose-600" />
        <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
          {t.admin.unauthorizedTitle}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {t.admin.backendCheckFailed}
        </p>
        {backendError && (
          <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {backendError}
          </p>
        )}
        <Link
          to="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
        >
          {t.admin.backHomeBtn}
        </Link>
      </div>
    );
  }

  const farmersCount = users.filter((u) => u.role === 'farmer').length;
  const buyersCount = users.filter((u) => u.role === 'buyer').length;

  const totalVolumeKg = lots.reduce((sum, l) => sum + l.quantityKg, 0);
  const savedKg = orders
    .filter((o) => o.status !== 'declined')
    .reduce((sum, o) => sum + o.quantityKg, 0);

  const criticalOrHighCount = lots.filter(
    (l) =>
      (l.status === 'available' || l.status === 'matched') &&
      (l.freshness.urgency === 'Critical' || l.freshness.urgency === 'High')
  ).length;

  const stageCounts = STAGES.map((stage) => {
    const matching = lots.filter((l) => l.freshness.stage === stage);
    const kg = matching.reduce((sum, l) => sum + l.quantityKg, 0);
    const pct =
      lots.length > 0 ? Math.round((matching.length / lots.length) * 100) : 0;
    return { stage, count: matching.length, kg, pct };
  });

  const handleExportReport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      mode: isFirebaseConfigured ? 'firebase' : 'demo_local',
      summary: {
        users: users.length,
        lots: lots.length,
        orders: orders.length,
        notifications: notifications.length,
        totalVolumeKg,
        savedKg,
      },
      lots,
      orders,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agripulse-system-report-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-700">
            <ShieldCheck className="h-4 w-4" />
            {t.admin.tag}
          </span>
          <h1 className="mt-0.5 text-2xl font-extrabold text-slate-900 sm:text-3xl">
            {t.admin.title}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{t.admin.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            {t.admin.exportBtn}
          </button>
          {!isFirebaseConfigured && (
            <button
              type="button"
              onClick={resetDemoData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <RefreshCw className="h-4 w-4" />
              {t.admin.resetBtn}
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t.admin.kpiUsers}
          value={users.length}
          subtitle={`${farmersCount} ${t.nav.roles.farmer} • ${buyersCount} ${t.nav.roles.buyer}`}
          icon={Users}
          tone="sky"
        />
        <StatCard
          title={t.admin.kpiTracked}
          value={`${totalVolumeKg} ${t.common.kg}`}
          subtitle={`${lots.length} ${t.admin.lotsCountLabel}`}
          icon={Package}
          tone="emerald"
        />
        <StatCard
          title={t.admin.kpiSaved}
          value={`${savedKg} ${t.common.kg}`}
          subtitle={`${orders.length} ${t.admin.kpiSavedSub}`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title={t.admin.kpiUrgent}
          value={criticalOrHighCount}
          subtitle={t.admin.kpiUrgentSub}
          icon={AlertTriangle}
          tone={criticalOrHighCount > 0 ? 'rose' : 'slate'}
        />
      </div>

      {/* 4-Stage Spoilage Distribution */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <BarChart3 className="h-5 w-5 text-brand-600" />
            {t.admin.distributionTitle}
          </h2>
          <DemoSimulationPill source={resolveCollectionFreshnessSource(lots)} />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stageCounts.map((item) => (
            <div
              key={item.stage}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex items-center justify-between">
                <FreshnessBadge stage={item.stage} />
                <span className="text-sm font-extrabold text-slate-900">
                  {item.pct}%
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all"
                  style={{ width: `${item.pct}%` }}
                />
              </div>
              <p className="mt-2.5 text-xs font-semibold text-slate-700">
                {item.count} {t.admin.lotsCountLabel} • {item.kg}{' '}
                {t.common.kg}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Harvest Lots Oversight Table */}
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-900">
          {t.admin.lotsTableTitle}
        </h2>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t.admin.colCropLot}</th>
                  <th className="px-4 py-3">{t.admin.colFarmer}</th>
                  <th className="px-4 py-3">{t.admin.colQtyPrice}</th>
                  <th className="px-4 py-3">{t.admin.colStage}</th>
                  <th className="px-4 py-3">{t.admin.colShelfLife}</th>
                  <th className="px-4 py-3">{t.admin.colLotStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lots.map((lot) => (
                  <tr key={lot.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">
                        {translateCropName(lot.cropName)}
                      </p>
                      <p className="text-xs text-slate-400">
                        {lot.location} • {lot.harvestDate}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {lot.farmerName}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">
                        {lot.quantityKg} {t.common.kg}
                      </span>{' '}
                      <span className="text-xs text-slate-500">
                        @ ₹{lot.pricePerKg}
                        {t.common.perKg}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FreshnessBadge stage={lot.freshness.stage} />
                        <UrgencyBadge urgency={lot.freshness.urgency} />
                        <DemoSimulationPill source={resolveLotFreshnessSource(lot)} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                      ~{formatDuration(lot.freshness.estimatedShelfLifeHours)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">
                        {t.status.lot[lot.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Users Directory */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900">
            {t.admin.usersTableTitle}
          </h2>
          <span className="text-xs text-slate-500">
            {t.common.demoAccountNotice}
          </span>
        </div>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t.admin.colNameOrg}</th>
                  <th className="px-4 py-3">{t.admin.colRole}</th>
                  <th className="px-4 py-3">{t.admin.colLocation}</th>
                  <th className="px-4 py-3">{t.admin.colEmail}</th>
                  <th className="px-4 py-3 text-right">
                    {t.admin.colDemoStatus}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{u.name}</p>
                      <p className="text-xs text-slate-500">
                        {u.organizationName || t.admin.individualOrg}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold uppercase text-slate-700">
                        {t.nav.roles[u.role]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.location}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.email}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleUserVerified(u.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                          u.verified
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        {u.verified ? t.admin.demoActive : t.admin.demoFlagged}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Global Orders Table */}
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-900">
          {t.admin.ordersTableTitle}
        </h2>
        <OrdersTable orders={orders} viewerRole="admin" />
      </section>
    </div>
  );
};
