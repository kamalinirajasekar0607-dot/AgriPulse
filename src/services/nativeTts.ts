import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { LanguageCode } from '../i18n';

export interface NativeTtsSpeakOptions {
  text: string;
  locales: string[];
  rate?: number;
  pitch?: number;
}

export interface NativeTtsSpeakResult {
  started: boolean;
  utteranceId: string;
  locale: string;
  engine: string;
}

export interface NativeTtsCheckResult {
  available: boolean;
  locale?: string;
  reason?: string;
  engine?: string;
  error?: string;
}

export interface NativeTtsPlugin {
  checkLanguage(options: { locales: string[] }): Promise<NativeTtsCheckResult>;
  speak(options: NativeTtsSpeakOptions): Promise<NativeTtsSpeakResult>;
  stop(): Promise<void>;
  addListener(
    eventName: 'ttsStart' | 'ttsDone' | 'ttsStop' | 'ttsError',
    listenerFunc: (event: {
      utteranceId?: string;
      interrupted?: boolean;
      errorCode?: number;
    }) => void
  ): Promise<PluginListenerHandle>;
}

export const NativeTts = registerPlugin<NativeTtsPlugin>('NativeTts');

export const ANDROID_TTS_LOCALES: Record<LanguageCode, string[]> = {
  en: ['en-IN', 'en-US', 'en'],
  ta: ['ta-IN', 'ta'],
  te: ['te-IN', 'te'],
  ml: ['ml-IN', 'ml'],
  hi: ['hi-IN', 'hi'],
};

export function isNativeAndroidTtsAvailable(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}
