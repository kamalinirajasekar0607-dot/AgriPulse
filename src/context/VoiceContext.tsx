import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { LanguageCode } from '../i18n';
import {
  isNativeAndroidSpeechPlatform,
  NativeSpeech,
} from '../services/nativeSpeech';
import {
  ANDROID_TTS_LOCALES,
  isNativeAndroidTtsAvailable,
  NativeTts,
} from '../services/nativeTts';
import { useLanguage } from './LanguageContext';

const LANGUAGE_LOCALE_MAP: Record<LanguageCode, string> = {
  en: 'en-US',
  ta: 'ta-IN',
  te: 'te-IN',
  ml: 'ml-IN',
  hi: 'hi-IN',
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function normalizeLangTag(tag: string): string {
  return tag.replace(/_/g, '-').trim().toLowerCase();
}

function findMatchingSpeechVoice(
  voices: SpeechSynthesisVoice[],
  language: LanguageCode,
  targetLocale: string
): SpeechSynthesisVoice | null {
  const normalizedTarget = normalizeLangTag(targetLocale);
  const baseLang = language.toLowerCase();

  // 1. Exact locale match (e.g., ta-in, te-in, ml-in, hi-in, en-us)
  const exactMatches = voices.filter(
    (v) => normalizeLangTag(v.lang) === normalizedTarget
  );
  if (exactMatches.length > 0) {
    return exactMatches.find((v) => v.localService) ?? exactMatches[0];
  }

  // 2. Same base language prefix match (never cross into English for other languages)
  const prefixMatches = voices.filter((v) => {
    const vBase = normalizeLangTag(v.lang).split('-')[0];
    return vBase === baseLang;
  });
  if (prefixMatches.length > 0) {
    return prefixMatches.find((v) => v.localService) ?? prefixMatches[0];
  }

  return null;
}

interface StartListeningOptions {
  onFinalResult?: (finalText: string) => void;
}

interface VoiceContextValue {
  isRecognitionSupported: boolean;
  isSynthesisSupported: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  isAudioLoading: boolean;
  availableVoices: SpeechSynthesisVoice[];
  hasVoiceForSelectedLanguage: boolean;
  transcript: string;
  interimTranscript: string;
  voiceError: string | null;
  lastSpokenText: string;
  startListening: (options?: StartListeningOptions) => void;
  stopListening: () => void;
  speak: (text: string) => void;
  repeatLastSpoken: () => void;
  stopSpeaking: () => void;
  clearTranscript: () => void;
  clearVoiceError: () => void;
}

const VoiceContext = createContext<VoiceContextValue | undefined>(undefined);

export const VoiceProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { language, t } = useLanguage();
  const targetLocale = LANGUAGE_LOCALE_MAP[language];

  const isNativeAndroid = isNativeAndroidTtsAvailable();
  const isNativeAndroidSpeech = isNativeAndroidSpeechPlatform();
  const isWebRecognitionSupported = Boolean(getSpeechRecognitionCtor());
  const [nativeSpeechAvailable, setNativeSpeechAvailable] = useState<boolean>(
    isNativeAndroidSpeech
  );
  const isRecognitionSupported = isNativeAndroidSpeech
    ? nativeSpeechAvailable
    : isWebRecognitionSupported;
  const isWebSynthesisSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const isSynthesisSupported = isNativeAndroid || isWebSynthesisSupported;

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [nativeHasVoiceForLang, setNativeHasVoiceForLang] = useState<boolean>(true);
  const [availableVoices, setAvailableVoices] = useState<
    SpeechSynthesisVoice[]
  >(() => (isWebSynthesisSupported ? window.speechSynthesis.getVoices() : []));
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState('');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalCallbackRef = useRef<((text: string) => void) | undefined>(
    undefined
  );
  const listenRequestIdRef = useRef(0);
  const speakRequestIdRef = useRef(0);
  const nativeUtteranceIdRef = useRef<string | null>(null);
  const voiceUnavailableMsgRef = useRef<string>(t.voice.voiceUnavailableForLanguage);
  voiceUnavailableMsgRef.current = t.voice.voiceUnavailableForLanguage;
  const voiceCopyRef = useRef(t.voice);
  voiceCopyRef.current = t.voice;
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const cleanupAudioElement = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.onplay = null;
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.src = '';
      } catch {
        // Ignore media cleanup errors
      }
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  const stopActiveOutput = useCallback(() => {
    speakRequestIdRef.current += 1;
    nativeUtteranceIdRef.current = null;

    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }

    cleanupAudioElement();

    if (isNativeAndroid) {
      void NativeTts.stop().catch(() => undefined);
    }

    if (isWebSynthesisSupported) {
      window.speechSynthesis.cancel();
    }

    setIsAudioLoading(false);
    setIsSpeaking(false);
  }, [cleanupAudioElement, isNativeAndroid, isWebSynthesisSupported]);

  // Check Android SpeechRecognizer availability and attach native speech listeners
  useEffect(() => {
    if (!isNativeAndroidSpeech) return;

    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    NativeSpeech.isAvailable()
      .then((res) => {
        if (!disposed) {
          setNativeSpeechAvailable(Boolean(res?.available));
        }
      })
      .catch(() => {
        if (!disposed) {
          setNativeSpeechAvailable(false);
        }
      });

    const setupSpeechListeners = async () => {
      try {
        const startHandle = await NativeSpeech.addListener('speechStart', () => {
          if (disposed) return;
          setIsListening(true);
          setInterimTranscript('');
        });
        const partialHandle = await NativeSpeech.addListener(
          'speechPartial',
          (ev) => {
            if (disposed) return;
            const partial = ev?.text?.trim();
            if (partial) {
              setInterimTranscript(partial);
            }
          }
        );
        const resultHandle = await NativeSpeech.addListener(
          'speechResult',
          (ev) => {
            if (disposed) return;
            const cleaned = ev?.text?.trim();
            setIsListening(false);
            setInterimTranscript('');
            if (cleaned) {
              setTranscript(cleaned);
              onFinalCallbackRef.current?.(cleaned);
            }
          }
        );
        const errorHandle = await NativeSpeech.addListener(
          'speechError',
          (ev) => {
            if (disposed) return;
            setIsListening(false);
            setInterimTranscript('');
            const copy = voiceCopyRef.current;
            const errCode = ev?.error;
            if (errCode === 'not-allowed') {
              setVoiceError(copy.micDeniedAndroid);
            } else if (errCode === 'no-speech') {
              setVoiceError(copy.noSpeechDetected);
            } else if (errCode !== 'aborted') {
              setVoiceError(copy.speechUnsupported);
            }
          }
        );
        const endHandle = await NativeSpeech.addListener('speechEnd', () => {
          if (disposed) return;
          setIsListening(false);
          setInterimTranscript('');
        });

        if (disposed) {
          void startHandle.remove();
          void partialHandle.remove();
          void resultHandle.remove();
          void errorHandle.remove();
          void endHandle.remove();
          return;
        }
        handles.push(
          startHandle,
          partialHandle,
          resultHandle,
          errorHandle,
          endHandle
        );
      } catch {
        // Ignore listener registration errors if native bridge is unavailable
      }
    };

    void setupSpeechListeners();

    return () => {
      disposed = true;
      for (const h of handles) {
        void h.remove().catch(() => undefined);
      }
    };
  }, [isNativeAndroidSpeech]);

  // Listen to native Android TextToSpeech lifecycle events
  useEffect(() => {
    if (!isNativeAndroid) return;

    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    const setupListeners = async () => {
      try {
        const startHandle = await NativeTts.addListener('ttsStart', (ev) => {
          if (disposed || !ev.utteranceId) return;
          if (ev.utteranceId === nativeUtteranceIdRef.current) {
            setIsSpeaking(true);
          }
        });
        const doneHandle = await NativeTts.addListener('ttsDone', (ev) => {
          if (disposed) return;
          if (!ev.utteranceId || ev.utteranceId === nativeUtteranceIdRef.current) {
            nativeUtteranceIdRef.current = null;
            setIsSpeaking(false);
          }
        });
        const stopHandle = await NativeTts.addListener('ttsStop', (ev) => {
          if (disposed) return;
          if (!ev.utteranceId || ev.utteranceId === nativeUtteranceIdRef.current) {
            nativeUtteranceIdRef.current = null;
            setIsSpeaking(false);
          }
        });
        const errHandle = await NativeTts.addListener('ttsError', (ev) => {
          if (disposed) return;
          if (!ev.utteranceId || ev.utteranceId === nativeUtteranceIdRef.current) {
            nativeUtteranceIdRef.current = null;
            setIsSpeaking(false);
            setVoiceError(voiceUnavailableMsgRef.current);
          }
        });
        if (disposed) {
          void startHandle.remove();
          void doneHandle.remove();
          void stopHandle.remove();
          void errHandle.remove();
          return;
        }
        handles.push(startHandle, doneHandle, stopHandle, errHandle);
      } catch {
        // Ignore listener registration errors if native bridge is unavailable
      }
    };

    void setupListeners();

    return () => {
      disposed = true;
      for (const h of handles) {
        void h.remove().catch(() => undefined);
      }
    };
  }, [isNativeAndroid]);

  // Check installed Android Google Speech Services voice availability per language
  useEffect(() => {
    if (!isNativeAndroid) return;
    let cancelled = false;

    NativeTts.checkLanguage({ locales: ANDROID_TTS_LOCALES[language] })
      .then((res) => {
        if (!cancelled) {
          setNativeHasVoiceForLang(Boolean(res?.available));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNativeHasVoiceForLang(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isNativeAndroid, language]);

  // Load browser voices and listen to speechSynthesis.onvoiceschanged
  useEffect(() => {
    if (!isWebSynthesisSupported || isNativeAndroid) return;

    const loadVoices = () => {
      const loaded = window.speechSynthesis.getVoices();
      if (loaded.length > 0) {
        setAvailableVoices(loaded);
      }
    };

    loadVoices();

    const synth = window.speechSynthesis;
    const prevHandler = synth.onvoiceschanged;
    synth.onvoiceschanged = () => {
      loadVoices();
      if (typeof prevHandler === 'function') {
        prevHandler.call(synth, new Event('voiceschanged'));
      }
    };

    return () => {
      if (synth.onvoiceschanged) {
        synth.onvoiceschanged = prevHandler ?? null;
      }
    };
  }, [isNativeAndroid, isWebSynthesisSupported]);

  // Immediately stop active audio & clear stale speech state when language switches
  useEffect(() => {
    stopActiveOutput();
    setVoiceError(null);
    setLastSpokenText('');
  }, [language, stopActiveOutput]);

  const stopSpeaking = useCallback(() => {
    stopActiveOutput();
  }, [stopActiveOutput]);

  const stopListening = useCallback(() => {
    listenRequestIdRef.current += 1;
    if (isNativeAndroidSpeech) {
      void NativeSpeech.stopListening().catch(() => undefined);
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    }
    setIsListening(false);
    setInterimTranscript('');
  }, [isNativeAndroidSpeech]);

  useEffect(() => {
    return () => {
      if (isNativeAndroidSpeech) {
        void NativeSpeech.cancelListening().catch(() => undefined);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
      stopActiveOutput();
    };
  }, [isNativeAndroidSpeech, stopActiveOutput]);

  const startListening = useCallback(
    (options?: StartListeningOptions) => {
      setVoiceError(null);
      const requestId = listenRequestIdRef.current + 1;
      listenRequestIdRef.current = requestId;

      if (isNativeAndroidSpeech) {
        stopActiveOutput();
        onFinalCallbackRef.current = options?.onFinalResult;

        void (async () => {
          try {
            await NativeSpeech.startListening({ locale: targetLocale });
            if (listenRequestIdRef.current !== requestId) {
              void NativeSpeech.cancelListening().catch(() => undefined);
            }
          } catch (err) {
            if (listenRequestIdRef.current !== requestId) return;
            setIsListening(false);
            setInterimTranscript('');
            const code =
              typeof err === 'object' && err !== null && 'code' in err
                ? String((err as { code?: unknown }).code ?? '')
                : '';
            if (code === 'PERMISSION_DENIED') {
              setVoiceError(voiceCopyRef.current.micDeniedAndroid);
            } else {
              setVoiceError(voiceCopyRef.current.speechUnsupported);
            }
          }
        })();
        return;
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setVoiceError(t.voice.speechUnsupported);
        return;
      }

      // Stop TTS output while microphone listens so speech does not self-trigger
      stopActiveOutput();

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore previous instance abort
        }
      }

      onFinalCallbackRef.current = options?.onFinalResult;

      try {
        const recognition = new Ctor();
        recognition.lang = targetLocale;
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          setIsListening(true);
          setInterimTranscript('');
        };

        recognition.onresult = (event) => {
          let finalChunk = '';
          let interimChunk = '';
          for (let i = 0; i < event.results.length; i += 1) {
            const res = event.results[i];
            const text = res[0]?.transcript ?? '';
            if (res.isFinal) {
              finalChunk += `${text} `;
            } else {
              interimChunk += `${text} `;
            }
          }

          if (interimChunk.trim()) {
            setInterimTranscript(interimChunk.trim());
          }

          if (finalChunk.trim()) {
            const cleaned = finalChunk.trim();
            setTranscript(cleaned);
            setInterimTranscript('');
            onFinalCallbackRef.current?.(cleaned);
          }
        };

        recognition.onerror = (event) => {
          setIsListening(false);
          setInterimTranscript('');
          if (
            event.error === 'not-allowed' ||
            event.error === 'service-not-allowed'
          ) {
            setVoiceError(t.voice.micDenied);
          } else if (event.error === 'no-speech') {
            setVoiceError(t.voice.noSpeechDetected);
          } else if (event.error !== 'aborted') {
            setVoiceError(t.voice.speechUnsupported);
          }
        };

        recognition.onend = () => {
          setIsListening(false);
          setInterimTranscript('');
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        setIsListening(false);
        setVoiceError(t.voice.micDenied);
      }
    },
    [isNativeAndroidSpeech, targetLocale, stopActiveOutput, t.voice]
  );

  // Tier 2: Express + msedge-tts backend audio fallback via HTMLAudioElement
  const speakViaBackend = useCallback(
    async (
      cleaned: string,
      langCode: LanguageCode,
      requestId: number,
      serverErrorMsg: string
    ) => {
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setIsAudioLoading(true);
      setIsSpeaking(false);
      setVoiceError(null);

      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleaned, language: langCode }),
          signal: controller.signal,
        });

        if (speakRequestIdRef.current !== requestId) return;

        if (!response.ok) {
          throw new Error(`TTS server responded with ${response.status}`);
        }

        const audioBlob = await response.blob();
        if (speakRequestIdRef.current !== requestId) return;

        if (!audioBlob || audioBlob.size === 0) {
          throw new Error('Empty audio response from TTS server.');
        }

        cleanupAudioElement();
        const objectUrl = URL.createObjectURL(audioBlob);
        audioUrlRef.current = objectUrl;

        const audio = new Audio(objectUrl);
        audioRef.current = audio;

        audio.onplay = () => {
          if (speakRequestIdRef.current !== requestId) return;
          setIsAudioLoading(false);
          setIsSpeaking(true);
        };

        audio.onended = () => {
          if (speakRequestIdRef.current !== requestId) return;
          cleanupAudioElement();
          setIsAudioLoading(false);
          setIsSpeaking(false);
        };

        audio.onerror = () => {
          if (speakRequestIdRef.current !== requestId) return;
          cleanupAudioElement();
          setIsAudioLoading(false);
          setIsSpeaking(false);
          setVoiceError(serverErrorMsg);
        };

        await audio.play();
      } catch (err) {
        if (controller.signal.aborted || speakRequestIdRef.current !== requestId) {
          return;
        }
        cleanupAudioElement();
        setIsAudioLoading(false);
        setIsSpeaking(false);
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setVoiceError(null);
        } else {
          setVoiceError(serverErrorMsg);
        }
      } finally {
        if (ttsAbortRef.current === controller) {
          ttsAbortRef.current = null;
        }
      }
    },
    [cleanupAudioElement]
  );

  // Tier 1 (browser SpeechSynthesis) -> Tier 2 (POST /api/tts)
  const speakWithResolvedVoices = useCallback(
    (
      cleaned: string,
      voices: SpeechSynthesisVoice[],
      langCode: LanguageCode,
      locale: string,
      requestId: number,
      serverErrorMsg: string
    ) => {
      if (speakRequestIdRef.current !== requestId) return;

      const matchedVoice = isWebSynthesisSupported
        ? findMatchingSpeechVoice(voices, langCode, locale)
        : null;

      if (!matchedVoice) {
        // Tier 2 fallback: Never force an English voice for non-English languages
        void speakViaBackend(cleaned, langCode, requestId, serverErrorMsg);
        return;
      }

      // Tier 1: Native browser SpeechSynthesis with matching voice
      setVoiceError(null);
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = locale;
      utterance.voice = matchedVoice;
      utterance.rate = 0.95;
      utterance.pitch = 1.02;

      utterance.onstart = () => {
        if (speakRequestIdRef.current !== requestId) return;
        setIsSpeaking(true);
      };

      utterance.onend = () => {
        if (speakRequestIdRef.current !== requestId) return;
        setIsSpeaking(false);
      };

      utterance.onerror = (event) => {
        if (speakRequestIdRef.current !== requestId) return;
        setIsSpeaking(false);
        if (event.error !== 'interrupted' && event.error !== 'canceled') {
          void speakViaBackend(cleaned, langCode, requestId, serverErrorMsg);
        }
      };

      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    },
    [isWebSynthesisSupported, speakViaBackend]
  );

  const speakViaNativeAndroid = useCallback(
    async (
      cleaned: string,
      langCode: LanguageCode,
      requestId: number,
      unavailableMsg: string,
      unsupportedMsg: string
    ) => {
      setVoiceError(null);
      setIsAudioLoading(false);
      setIsSpeaking(true);

      try {
        const result = await NativeTts.speak({
          text: cleaned,
          locales: ANDROID_TTS_LOCALES[langCode],
          rate: 0.95,
          pitch: 1.02,
        });

        if (speakRequestIdRef.current !== requestId) {
          void NativeTts.stop().catch(() => undefined);
          return;
        }

        nativeUtteranceIdRef.current = result.utteranceId || null;
        setNativeHasVoiceForLang(true);
      } catch (err) {
        if (speakRequestIdRef.current !== requestId) return;
        nativeUtteranceIdRef.current = null;
        setIsSpeaking(false);

        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code ?? '')
            : '';

        if (code === 'VOICE_UNAVAILABLE') {
          setNativeHasVoiceForLang(false);
          setVoiceError(unavailableMsg);
        } else if (code === 'ENGINE_UNAVAILABLE') {
          setVoiceError(unsupportedMsg);
        } else {
          setVoiceError(unavailableMsg);
        }
      }
    },
    []
  );

  const speak = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;

      stopActiveOutput();
      const requestId = speakRequestIdRef.current;
      setLastSpokenText(cleaned);

      if (isNativeAndroid) {
        void speakViaNativeAndroid(
          cleaned,
          language,
          requestId,
          t.voice.voiceUnavailableForLanguage,
          t.voice.ttsUnsupported
        );
        return;
      }

      if (!isWebSynthesisSupported) {
        void speakViaBackend(
          cleaned,
          language,
          requestId,
          t.voice.ttsServerError
        );
        return;
      }

      const currentVoices = window.speechSynthesis.getVoices();
      const voicesToUse =
        currentVoices.length > 0 ? currentVoices : availableVoices;

      if (voicesToUse.length > 0) {
        if (currentVoices.length > 0 && availableVoices.length === 0) {
          setAvailableVoices(currentVoices);
        }
        speakWithResolvedVoices(
          cleaned,
          voicesToUse,
          language,
          targetLocale,
          requestId,
          t.voice.ttsServerError
        );
        return;
      }

      // Wait briefly for browser voiceschanged before deciding Tier 1 vs Tier 2
      let settled = false;
      const finish = (loaded: SpeechSynthesisVoice[]) => {
        if (settled || speakRequestIdRef.current !== requestId) return;
        settled = true;
        window.speechSynthesis.removeEventListener('voiceschanged', onVoices);
        if (loaded.length > 0) {
          setAvailableVoices(loaded);
        }
        speakWithResolvedVoices(
          cleaned,
          loaded,
          language,
          targetLocale,
          requestId,
          t.voice.ttsServerError
        );
      };

      const onVoices = () => {
        const loaded = window.speechSynthesis.getVoices();
        if (loaded.length > 0) {
          finish(loaded);
        }
      };

      window.speechSynthesis.addEventListener('voiceschanged', onVoices);
      window.setTimeout(() => {
        finish(window.speechSynthesis.getVoices());
      }, 450);
    },
    [
      availableVoices,
      isNativeAndroid,
      isWebSynthesisSupported,
      language,
      speakViaBackend,
      speakViaNativeAndroid,
      speakWithResolvedVoices,
      stopActiveOutput,
      t.voice.ttsServerError,
      t.voice.ttsUnsupported,
      t.voice.voiceUnavailableForLanguage,
      targetLocale,
    ]
  );

  const repeatLastSpoken = useCallback(() => {
    if (lastSpokenText) {
      speak(lastSpokenText);
    }
  }, [lastSpokenText, speak]);

  const clearTranscript = useCallback(() => {
    setTranscript('');
    setInterimTranscript('');
  }, []);

  const clearVoiceError = useCallback(() => {
    setVoiceError(null);
  }, []);

  const hasVoiceForSelectedLanguage = isNativeAndroid
    ? nativeHasVoiceForLang
    : Boolean(findMatchingSpeechVoice(availableVoices, language, targetLocale));

  const value: VoiceContextValue = {
    isRecognitionSupported,
    isSynthesisSupported,
    isListening,
    isSpeaking,
    isAudioLoading,
    availableVoices,
    hasVoiceForSelectedLanguage,
    transcript,
    interimTranscript,
    voiceError,
    lastSpokenText,
    startListening,
    stopListening,
    speak,
    repeatLastSpoken,
    stopSpeaking,
    clearTranscript,
    clearVoiceError,
  };

  return (
    <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>
  );
};

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error('useVoice must be used inside VoiceProvider.');
  }
  return ctx;
}
