import { en } from './en';
import { hi } from './hi';
import { ml } from './ml';
import { ta } from './ta';
import { te } from './te';
import { LanguageCode, SUPPORTED_LANGUAGES, TranslationDictionary } from './types';

export const TRANSLATIONS: Record<LanguageCode, TranslationDictionary> = {
  en,
  ta,
  te,
  ml,
  hi,
};

export { SUPPORTED_LANGUAGES };
export type { LanguageCode, TranslationDictionary };
