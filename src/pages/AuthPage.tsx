import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sprout,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage } from '../context/LanguageContext';
import { PendingGoogleUser } from '../services/dataService';
import { SUPPORTED_DEMO_CROPS } from '../services/freshnessService';
import { BuyerPreferences } from '../types/domain';

type PublicRole = 'farmer' | 'buyer';

export const AuthPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const modeParam =
    searchParams.get('mode') === 'register' ? 'register' : 'login';
  const roleParam = searchParams.get('role');
  const parsedParamRole: PublicRole | null =
    roleParam === 'buyer' || roleParam === 'farmer' ? roleParam : null;

  const [mode, setMode] = useState<'login' | 'register'>(modeParam);
  const [role, setRole] = useState<PublicRole | null>(parsedParamRole);
  const [pendingGoogleUser, setPendingGoogleUser] =
    useState<PendingGoogleUser | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('Nashik, Maharashtra');
  const [organizationName, setOrganizationName] = useState('');

  // Buyer preferences
  const [businessType, setBusinessType] =
    useState<BuyerPreferences['businessType']>('Retail / Supermarket');
  const [selectedCrops, setSelectedCrops] = useState<string[]>([
    'Tomato',
    'Mango',
  ]);
  const [minQuantityKg, setMinQuantityKg] = useState(50);
  const [maxQuantityKg, setMaxQuantityKg] = useState(1500);
  const [maxPricePerKg, setMaxPricePerKg] = useState(50);
  const [fastPickupHours, setFastPickupHours] = useState(12);
  const [acceptsModerateOrSevere, setAcceptsModerateOrSevere] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    isFirebaseConfigured,
    users,
    currentUser,
    isAuthorizedAdmin,
    mlStatus,
    login,
    loginWithGoogle,
    completeGoogleRegistration,
    register,
    loginAsDemoUser,
  } = useApp();
  const { t, translateCropName } = useLanguage();
  const navigate = useNavigate();

  useEffect(() => {
    setMode(modeParam);
    if (parsedParamRole) {
      setRole(parsedParamRole);
    }
  }, [modeParam, parsedParamRole]);

  useEffect(() => {
    if (currentUser) {
      if (currentUser.role === 'admin' && isAuthorizedAdmin) {
        navigate('/admin');
      } else if (currentUser.role === 'buyer') {
        navigate('/buyer');
      } else {
        navigate('/farmer');
      }
    }
  }, [currentUser, isAuthorizedAdmin, navigate]);

  const toggleCrop = (crop: string) => {
    setSelectedCrops((prev) =>
      prev.includes(crop) ? prev.filter((c) => c !== crop) : [...prev, crop]
    );
  };

  const buildBuyerPreferences = (): BuyerPreferences => ({
    preferredCrops: selectedCrops.length > 0 ? selectedCrops : ['All'],
    minQuantityKg,
    maxQuantityKg,
    maxPricePerKg,
    acceptsModerateOrSevere,
    fastPickupHours,
    businessType,
  });

  const handleGoogleSignIn = async () => {
    setError(null);
    if (mode === 'register' && !role) {
      setError(t.auth.selectRoleRequired);
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await loginWithGoogle({
        role: mode === 'register' ? role : null,
        location,
        organizationName: organizationName.trim(),
        ...(role === 'buyer'
          ? { buyerPreferences: buildBuyerPreferences() }
          : {}),
      });

      if (outcome.status === 'needs_role') {
        setPendingGoogleUser(outcome.pendingUser);
        setRole(null);
        return;
      }

      const signedIn = outcome.profile;
      if (signedIn.role === 'admin') {
        navigate('/admin');
      } else {
        navigate(`/${signedIn.role}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.errAuthFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteGoogleRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingGoogleUser) return;
    if (!role) {
      setError(t.auth.selectRoleRequired);
      return;
    }
    setError(null);
    setSubmitting(true);

    try {
      const created = await completeGoogleRegistration(
        pendingGoogleUser,
        role,
        {
          location,
          organizationName: organizationName.trim(),
          ...(role === 'buyer'
            ? { buyerPreferences: buildBuyerPreferences() }
            : {}),
        }
      );
      setPendingGoogleUser(null);
      navigate(`/${created.role}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.errAuthFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        const loggedIn = await login(email, password);
        if (loggedIn.role === 'admin') {
          navigate('/admin');
        } else {
          navigate(`/${loggedIn.role}`);
        }
      } else {
        if (!role) {
          throw new Error(t.auth.selectRoleRequired);
        }
        if (!name.trim() || !email.trim() || !password.trim()) {
          throw new Error(t.auth.errRequiredFields);
        }

        const created = await register(
          {
            name: name.trim(),
            email: email.trim(),
            role,
            phone: phone.trim() || '+91 90000 00000',
            location: location.trim(),
            organizationName: organizationName.trim(),
            ...(role === 'buyer'
              ? { buyerPreferences: buildBuyerPreferences() }
              : {}),
          },
          password
        );
        navigate(`/${created.role}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.errAuthFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const renderRoleSelector = () => (
    <div>
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
        {t.auth.roleLabel} *
      </label>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            setRole('farmer');
            setError(null);
          }}
          className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
            role === 'farmer'
              ? 'border-brand-600 bg-brand-50/70 text-brand-900 ring-1 ring-brand-600'
              : 'border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Sprout className="h-5 w-5 text-brand-600" />
          <div>
            <p className="text-sm font-bold">{t.auth.farmerRoleTitle}</p>
            <p className="text-[11px] text-slate-500">
              {t.auth.farmerRoleDesc}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setRole('buyer');
            setError(null);
          }}
          className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
            role === 'buyer'
              ? 'border-brand-600 bg-brand-50/70 text-brand-900 ring-1 ring-brand-600'
              : 'border-slate-200 hover:bg-slate-50'
          }`}
        >
          <ShoppingBag className="h-5 w-5 text-brand-600" />
          <div>
            <p className="text-sm font-bold">{t.auth.buyerRoleTitle}</p>
            <p className="text-[11px] text-slate-500">
              {t.auth.buyerRoleDesc}
            </p>
          </div>
        </button>
      </div>
    </div>
  );

  const renderBuyerPrefs = () => (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
        {t.auth.buyerPrefsTitle}
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            {t.auth.buyerCategoryLabel}
          </label>
          <select
            value={businessType}
            onChange={(e) =>
              setBusinessType(
                e.target.value as BuyerPreferences['businessType']
              )
            }
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
          >
            <option value="Retail / Supermarket">Retail / Supermarket</option>
            <option value="Wholesale Mandi">Wholesale Mandi</option>
            <option value="Food Processing">Food Processing</option>
            <option value="Cold-Chain Distributor">Cold-Chain Distributor</option>
            <option value="Bio-Compost / Feed">Bio-Compost / Feed</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            {t.auth.maxPriceLabel}
          </label>
          <input
            type="number"
            min={1}
            value={maxPricePerKg}
            onChange={(e) => setMaxPricePerKg(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            {t.auth.minQtyLabel}
          </label>
          <input
            type="number"
            min={10}
            value={minQuantityKg}
            onChange={(e) => setMinQuantityKg(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            {t.auth.maxQtyLabel}
          </label>
          <input
            type="number"
            min={20}
            value={maxQuantityKg}
            onChange={(e) => setMaxQuantityKg(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            {t.auth.pickupSlaLabel}
          </label>
          <input
            type="number"
            min={2}
            max={48}
            value={fastPickupHours}
            onChange={(e) => setFastPickupHours(Number(e.target.value))}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700">
          {t.auth.preferredCropsLabel}
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SUPPORTED_DEMO_CROPS.slice(0, 8).map((crop) => {
            const active = selectedCrops.includes(crop);
            return (
              <button
                key={crop}
                type="button"
                onClick={() => toggleCrop(crop)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                {translateCropName(crop)}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-700">
        <input
          type="checkbox"
          checked={acceptsModerateOrSevere}
          onChange={(e) => setAcceptsModerateOrSevere(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-brand-600"
        />
        {t.auth.acceptSpoilageLabel}
      </label>
    </div>
  );

  const visibleDemoUsers = users.filter((u) => u.role !== 'admin');

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-8 py-4 lg:grid-cols-12">
      {/* Left: Auth Form */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-7">
        {pendingGoogleUser ? (
          <form onSubmit={handleCompleteGoogleRole} className="space-y-5">
            <div className="border-b border-slate-100 pb-4">
              <h1 className="text-2xl font-extrabold text-slate-900">
                {t.auth.completeGoogleTitle}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {t.auth.completeGoogleSubtitle} ({pendingGoogleUser.email})
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {renderRoleSelector()}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {t.auth.locationLabel}
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t.auth.locationPlaceholder}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {role === 'buyer'
                    ? t.auth.businessNameLabel
                    : t.auth.farmNameLabel}
                </label>
                <input
                  type="text"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder={
                    role === 'buyer'
                      ? t.auth.businessNamePlaceholder
                      : t.auth.farmNamePlaceholder
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>

            {role === 'buyer' && renderBuyerPrefs()}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
            >
              {submitting ? t.auth.submitting : t.auth.completeGoogleBtn}
            </button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900">
                  {mode === 'login'
                    ? t.auth.signInTitle
                    : t.auth.registerTitle}
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  {mode === 'login'
                    ? t.auth.signInSubtitle
                    : t.auth.registerSubtitle}
                </p>
              </div>
              <div className="flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setShowPassword(false);
                    setError(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {t.auth.signInTab}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setShowPassword(false);
                    setError(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {t.auth.registerTab}
                </button>
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'register' && renderRoleSelector()}

              {mode === 'register' && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {t.auth.fullNameLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t.auth.fullNamePlaceholder}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {t.auth.phoneLabel}
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t.auth.phonePlaceholder}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t.auth.emailLabel}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.auth.emailPlaceholder}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t.auth.passwordLabel}
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={
                        mode === 'login' ? 'current-password' : 'new-password'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.auth.passwordPlaceholder}
                      className="w-full rounded-xl border border-slate-200 py-2 pl-3 pr-11 text-sm focus:border-brand-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword
                          ? t.auth.hidePassword
                          : t.auth.showPassword
                      }
                      aria-pressed={showPassword}
                      title={
                        showPassword
                          ? t.auth.hidePassword
                          : t.auth.showPassword
                      }
                      className="absolute inset-y-0 right-0 flex items-center justify-center rounded-r-xl px-3 text-slate-500 transition hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {mode === 'register' && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {t.auth.locationLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder={t.auth.locationPlaceholder}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {role === 'buyer'
                        ? t.auth.businessNameLabel
                        : t.auth.farmNameLabel}
                    </label>
                    <input
                      type="text"
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder={
                        role === 'buyer'
                          ? t.auth.businessNamePlaceholder
                          : t.auth.farmNamePlaceholder
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && role === 'buyer' && renderBuyerPrefs()}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
              >
                {submitting
                  ? t.auth.submitting
                  : mode === 'login'
                  ? t.auth.submitSignIn
                  : role === 'buyer'
                  ? t.auth.submitRegisterBuyer
                  : t.auth.submitRegisterFarmer}
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink text-xs font-medium text-slate-400">
                  {t.auth.orContinueWith}
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={submitting || !isFirebaseConfigured}
                onClick={() => void handleGoogleSignIn()}
                title={!isFirebaseConfigured ? t.auth.googleDemoHint : undefined}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                {t.auth.continueWithGoogle}
              </button>
              {!isFirebaseConfigured && (
                <p className="text-center text-[11px] text-slate-400">
                  {t.auth.googleDemoHint}
                </p>
              )}
            </form>
          </>
        )}
      </div>

      {/* Right: Quick Demo Personas (public Farmer/Buyer only — never Admin) */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-brand-700">
            <Sparkles className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900">
              {isFirebaseConfigured
                ? t.auth.firebasePersonasTitle
                : t.auth.demoPersonasTitle}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {isFirebaseConfigured
              ? t.auth.firebasePersonasSubtitle
              : t.auth.demoPersonasSubtitle}
          </p>

          {!isFirebaseConfigured && (
            <div className="mt-4 space-y-2.5">
              {visibleDemoUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    loginAsDemoUser(u.id);
                    navigate(`/${u.role}`);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">
                        {u.name}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                        {t.nav.roles[u.role]}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {u.organizationName || u.location} • {u.email}
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-600" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white">
          <div className="flex items-center gap-2 text-brand-400">
            <ShieldCheck className="h-5 w-5" />
            <h3 className="text-sm font-bold">{t.auth.architectureTitle}</h3>
          </div>
          <ul className="mt-2.5 space-y-1.5 text-xs text-slate-300">
            <li>• {t.auth.architecturePoint1}</li>
            <li>• {t.auth.architecturePoint2}</li>
            <li>
              •{' '}
              {mlStatus.imageModelReady && mlStatus.shelfLifeModelReady
                ? t.auth.architecturePoint3Ml
                : t.auth.architecturePoint3}
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
