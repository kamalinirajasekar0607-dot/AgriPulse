import React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageCode, SUPPORTED_LANGUAGES } from '../../i18n';

interface LanguageSelectorProps {
  compact?: boolean;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  compact = false,
}) => {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
      <Globe className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
      <label htmlFor="agripulse-lang-select" className="sr-only">
        {t.common.languageLabel}
      </label>
      <select
        id="agripulse-lang-select"
        value={language}
        onChange={(e) => setLanguage(e.target.value as LanguageCode)}
        aria-label={t.common.languageLabel}
        className={`cursor-pointer bg-transparent font-semibold text-slate-800 focus:outline-none ${
          compact ? 'text-xs' : 'text-xs sm:text-sm'
        }`}
      >
        {SUPPORTED_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.nativeName} ({lang.englishName})
          </option>
        ))}
      </select>
    </div>
  );
};
