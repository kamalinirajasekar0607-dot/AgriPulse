import React from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';

interface VoiceControlsProps {
  textToRead?: string;
  onSpeechCaptured?: (text: string) => void;
  showTranscriptBox?: boolean;
  onApplyTranscript?: (text: string) => void;
  compact?: boolean;
}

export const VoiceControls: React.FC<VoiceControlsProps> = ({
  textToRead,
  onSpeechCaptured,
  showTranscriptBox = true,
  onApplyTranscript,
  compact = false,
}) => {
  const { t } = useLanguage();
  const {
    isRecognitionSupported,
    isListening,
    isSpeaking,
    isAudioLoading,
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
  } = useVoice();

  const displaySpeech = interimTranscript || transcript;

  return (
    <div className="space-y-3">
      {/* Primary Voice Control Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {!isListening ? (
          <button
            type="button"
            onClick={() =>
              startListening({
                onFinalResult: (spoken) => onSpeechCaptured?.(spoken),
              })
            }
            className={`inline-flex items-center gap-2 rounded-xl bg-brand-600 font-bold text-white shadow-sm transition hover:bg-brand-700 active:scale-[0.99] ${
              compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
            }`}
          >
            <Mic className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
            {t.voice.startSpeaking}
          </button>
        ) : (
          <button
            type="button"
            onClick={stopListening}
            className={`inline-flex items-center gap-2 rounded-xl bg-rose-600 font-bold text-white shadow-sm transition hover:bg-rose-700 ${
              compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
            }`}
          >
            <MicOff className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
            {t.voice.stopListening}
          </button>
        )}

        {textToRead && (
          <button
            type="button"
            onClick={() => speak(textToRead)}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 ${
              compact ? 'px-2.5 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'
            }`}
          >
            <Volume2 className="h-4 w-4 text-brand-600" />
            {t.voice.readAloud}
          </button>
        )}

        <button
          type="button"
          onClick={repeatLastSpoken}
          disabled={!lastSpokenText && !textToRead}
          title={t.voice.repeat}
          className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 ${
            compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-sm'
          }`}
        >
          <RotateCcw className="h-4 w-4" />
          {t.voice.repeat}
        </button>

        {(isSpeaking || isAudioLoading) && (
          <button
            type="button"
            onClick={stopSpeaking}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 font-semibold text-amber-900 transition hover:bg-amber-100 ${
              compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-sm'
            }`}
          >
            <VolumeX className="h-4 w-4" />
            {t.voice.stopSpeaking}
          </button>
        )}
      </div>

      {/* Live Status Indicators */}
      {isListening && (
        <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-800">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-600 animate-pulse" />
          {t.voice.listeningStatus}
        </div>
      )}

      {isAudioLoading && (
        <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t.voice.audioLoadingStatus}
        </div>
      )}

      {isSpeaking && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">
          <Volume2 className="h-4 w-4" />
          {t.voice.speakingStatus}
        </div>
      )}

      {/* Browser Compatibility Fallbacks & Mic Errors */}
      {!isRecognitionSupported && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t.voice.speechUnsupported}</span>
        </div>
      )}

      {voiceError && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{voiceError}</span>
          </div>
          <button
            type="button"
            onClick={clearVoiceError}
            className="font-semibold underline"
          >
            {t.common.dismiss}
          </button>
        </div>
      )}

      {/* Recognized Speech Verification Box */}
      {showTranscriptBox && displaySpeech && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {t.voice.recognizedTextLabel}
            </p>
            <button
              type="button"
              onClick={clearTranscript}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.voice.clearSpeech}
            </button>
          </div>
          <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900">
            “{displaySpeech}”
          </p>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {t.voice.verifyBeforeSave}
          </p>
          {onApplyTranscript && transcript && (
            <button
              type="button"
              onClick={() => onApplyTranscript(transcript)}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
            >
              <Check className="h-3.5 w-3.5" />
              {t.voice.applyToField}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
