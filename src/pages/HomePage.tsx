import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sprout,
  Truck,
  Volume2,
} from 'lucide-react';
import {
  DemoSimulationPill,
  FreshnessBadge,
  resolveCollectionFreshnessSource,
} from '../components/ui/StatusBadges';
import { useApp } from '../context/AppContext';
import { useLanguage } from '../context/LanguageContext';
import { useVoice } from '../context/VoiceContext';
import { FreshnessAssessment, FreshnessStage } from '../types/domain';

const STAGE_ORDER: FreshnessStage[] = [
  'Fresh',
  'Early Spoilage',
  'Moderate',
  'Severe',
];

export const HomePage: React.FC = () => {
  const { lots, orders, users, isFirebaseConfigured, isAuthorizedAdmin, mlStatus } =
    useApp();
  const { t } = useLanguage();
  const { speak } = useVoice();

  const backendMlSource: FreshnessAssessment['source'] =
    mlStatus.imageModelReady && mlStatus.shelfLifeModelReady
      ? 'ml_mobilenetv2_shelflife'
      : mlStatus.shelfLifeModelReady
      ? 'ml_shelflife_no_image'
      : 'demo_heuristic';

  const homePillSource: FreshnessAssessment['source'] =
    lots.length > 0 ? resolveCollectionFreshnessSource(lots) : backendMlSource;

  const totalVolumeKg = lots.reduce((sum, l) => sum + l.quantityKg, 0);
  const confirmedOrCompletedKg = orders
    .filter((o) => o.status !== 'declined')
    .reduce((sum, o) => sum + o.quantityKg, 0);

  const handleReadHomeGuide = () => {
    const guide = `${t.home.heroTitle}. ${t.home.heroSubtitle} ${t.home.workflowSteps.step1Title}: ${t.home.workflowSteps.step1Desc}`;
    speak(guide);
  };

  return (
    <div className="space-y-10 pb-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900 p-6 text-white shadow-xl sm:p-12">
        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200">
            <Sparkles className="h-3.5 w-3.5" />
            {t.home.badge}
          </div>

          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
            {t.home.heroTitle}
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-emerald-100/90 sm:text-base">
            {t.home.heroSubtitle}
          </p>

          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to="/farmer"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-600"
            >
              <Sprout className="h-4 w-4" />
              {t.home.ctaFarmer}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/buyer"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3.5 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20"
            >
              <ShoppingBag className="h-4 w-4" />
              {t.home.ctaBuyer}
            </Link>
            {isAuthorizedAdmin && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-3.5 text-sm font-semibold text-emerald-100 transition hover:bg-white/10"
              >
                <ShieldCheck className="h-4 w-4" />
                {t.home.ctaAdmin}
              </Link>
            )}
            <button
              type="button"
              onClick={handleReadHomeGuide}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/30 bg-emerald-500/20 px-4 py-3.5 text-sm font-bold text-white transition hover:bg-emerald-500/30"
            >
              <Volume2 className="h-4 w-4" />
              {t.home.readPageAloud}
            </button>
          </div>
        </div>

        {/* Live Snapshot Strip */}
        <div className="mt-10 grid grid-cols-2 gap-3 border-t border-white/10 pt-6 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-3.5 backdrop-blur">
            <p className="text-xs text-emerald-200">{t.home.statAccounts}</p>
            <p className="mt-1 text-2xl font-extrabold">{users.length}</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5 backdrop-blur">
            <p className="text-xs text-emerald-200">{t.home.statVolume}</p>
            <p className="mt-1 text-2xl font-extrabold">
              {totalVolumeKg} {t.common.kg}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5 backdrop-blur">
            <p className="text-xs text-emerald-200">{t.home.statSaved}</p>
            <p className="mt-1 text-2xl font-extrabold">
              {confirmedOrCompletedKg} {t.common.kg}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3.5 backdrop-blur">
            <p className="text-xs text-emerald-200">{t.home.statMode}</p>
            <p className="mt-1 text-sm font-bold text-amber-300">
              {isFirebaseConfigured ? t.home.modeFirebase : t.home.modeDemo}
            </p>
          </div>
        </div>
      </section>

      {/* 4-Stage Freshness & Routing Architecture */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">
              {t.home.stagesTitle}
            </h2>
            <p className="text-sm text-slate-500">{t.home.stagesSubtitle}</p>
          </div>
          <DemoSimulationPill source={homePillSource} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STAGE_ORDER.map((stage) => {
            const guide = t.home.stageGuides[stage];
            return (
              <div
                key={stage}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <FreshnessBadge stage={stage} />
                  <span className="text-xs font-semibold text-slate-500">
                    {guide.urgency}
                  </span>
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-400">
                  {t.home.stageWindowLabel}: {guide.window}
                </p>
                <p className="mt-1.5 text-sm font-medium text-slate-800">
                  {guide.route}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* End-to-End Workflow Steps */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2 className="text-xl font-extrabold text-slate-900">
          {t.home.workflowTitle}
        </h2>
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-4">
          <div className="space-y-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Sprout className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {t.home.workflowSteps.step1Title}
            </h3>
            <p className="text-xs text-slate-600">
              {t.home.workflowSteps.step1Desc}
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Clock className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {t.home.workflowSteps.step2Title}
            </h3>
            <p className="text-xs text-slate-600">
              {t.home.workflowSteps.step2Desc}
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <BellRing className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {t.home.workflowSteps.step3Title}
            </h3>
            <p className="text-xs text-slate-600">
              {t.home.workflowSteps.step3Desc}
            </p>
          </div>
          <div className="space-y-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Truck className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {t.home.workflowSteps.step4Title}
            </h3>
            <p className="text-xs text-slate-600">
              {t.home.workflowSteps.step4Desc}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 text-brand-600" />
            <span>{t.home.readyNote}</span>
          </div>
          <Link
            to="/auth?mode=login"
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            {t.home.openAuthBtn}
          </Link>
        </div>
      </section>
    </div>
  );
};
