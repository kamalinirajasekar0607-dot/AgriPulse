import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeSpeechAvailableResult {
  available: boolean;
  permission?: string;
}

export interface NativeSpeechPermissionResult {
  granted: boolean;
  state?: string;
}

export interface NativeSpeechStartOptions {
  locale: string;
}

export interface NativeSpeechStartResult {
  started: boolean;
  locale: string;
}

export interface NativeSpeechPlugin {
  isAvailable(): Promise<NativeSpeechAvailableResult>;
  checkMicrophonePermission(): Promise<NativeSpeechPermissionResult>;
  requestMicrophonePermission(): Promise<NativeSpeechPermissionResult>;
  startListening(options: NativeSpeechStartOptions): Promise<NativeSpeechStartResult>;
  stopListening(): Promise<void>;
  cancelListening(): Promise<void>;
  addListener(
    eventName: 'speechStart' | 'speechEnd',
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechPartial' | 'speechResult',
    listenerFunc: (event: { text?: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechError',
    listenerFunc: (event: { error?: string; androidErrorCode?: number }) => void
  ): Promise<PluginListenerHandle>;
}

export const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

export function isNativeAndroidSpeechPlatform(): boolean {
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
