import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  LanguageCode,
  SUPPORTED_LANGUAGES,
  TranslationDictionary,
  TRANSLATIONS,
} from '../i18n';
import {
  FreshnessStage,
  OrderStatus,
  StorageCondition,
  UrgencyLevel,
} from '../types/domain';

const LANGUAGE_STORAGE_KEY = 'agripulse_language_v1';

interface LanguageContextValue {
  language: LanguageCode;
  speechLocale: string;
  setLanguage: (lang: LanguageCode) => void;
  t: TranslationDictionary;
  translateFreshnessStage: (stage: FreshnessStage) => string;
  translateUrgency: (urgency: UrgencyLevel) => string;
  translateOrderStatus: (status: OrderStatus) => string;
  translateStorageLabel: (condition: StorageCondition) => string;
  translateCropName: (cropName: string) => string;
  formatDuration: (hours: number) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(
  undefined
);

function getInitialLanguage(): LanguageCode {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (
      saved === 'en' ||
      saved === 'ta' ||
      saved === 'te' ||
      saved === 'ml' ||
      saved === 'hi'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [language, setLanguageState] = useState<LanguageCode>(getInitialLanguage);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = TRANSLATIONS[language];

  const speechLocale = useMemo(() => {
    const meta = SUPPORTED_LANGUAGES.find((l) => l.code === language);
    return meta?.speechLocale ?? 'en-US';
  }, [language]);

  const translateFreshnessStage = useCallback(
    (stage: FreshnessStage) => t.status.freshness[stage] ?? stage,
    [t]
  );

  const translateUrgency = useCallback(
    (urgency: UrgencyLevel) => t.status.urgency[urgency] ?? urgency,
    [t]
  );

  const translateOrderStatus = useCallback(
    (status: OrderStatus) => t.status.order[status] ?? status,
    [t]
  );

  const translateStorageLabel = useCallback(
    (condition: StorageCondition) => t.storage[condition]?.label ?? condition,
    [t]
  );

  const translateCropName = useCallback(
    (cropName: string) => {
      const exact = t.crops[cropName];
      if (exact) return exact;
      const key = Object.keys(t.crops).find(
        (k) => k.toLowerCase() === cropName.trim().toLowerCase()
      );
      return key ? t.crops[key] : cropName;
    },
    [t]
  );

  const formatDuration = useCallback(
    (hours: number) => {
      if (hours < 24) return `${hours} ${t.common.hoursShort}`;
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      return remHours > 0
        ? `${days}${t.common.daysShort} ${remHours}${t.common.hoursShort}`
        : `${days} ${t.common.daysWord}`;
    },
    [t]
  );

  const value: LanguageContextValue = {
    language,
    speechLocale,
    setLanguage,
    t,
    translateFreshnessStage,
    translateUrgency,
    translateOrderStatus,
    translateStorageLabel,
    translateCropName,
    formatDuration,
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used inside LanguageProvider.');
  }
  return ctx;
}
