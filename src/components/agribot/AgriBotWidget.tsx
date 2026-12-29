import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAgriBot, VoiceHarvestDraft } from '../../context/AgriBotContext';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { useVoice } from '../../context/VoiceContext';
import { matchBuyersForLot } from '../../services/matchingEngine';
import {
  extractCropFromSpeech,
  extractDateFromSpeech,
  extractNumberFromSpeech,
} from '../../utils/speechParsers';
import { AgriBotAvatar } from './AgriBotAvatar';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
}

type WizardStep = 'idle' | 'crop' | 'quantity' | 'price' | 'location' | 'harvestDate';

export const AgriBotWidget: React.FC = () => {
  const {
    isOpen,
    isDismissed,
    setIsOpen,
    setIsDismissed,
    pendingAnnouncement,
    openHarvestWithDraft,
  } = useAgriBot();
  const { lots, users, myNotifications, currentUser } = useApp();
  const {
    language,
    t,
    translateCropName,
    translateFreshnessStage,
    formatDuration,
  } = useLanguage();
  const {
    isListening,
    isSpeaking,
    isAudioLoading,
    isRecognitionSupported,
    lastSpokenText,
    voiceError,
    startListening,
    stopListening,
    speak,
    repeatLastSpoken,
    stopSpeaking,
    clearVoiceError,
  } = useVoice();

  const location = useLocation();
  const navigate = useNavigate();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [wizardStep, setWizardStep] = useState<WizardStep>('idle');
  const [wizardDraft, setWizardDraft] = useState<VoiceHarvestDraft>({});
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [showWelcomeBubble, setShowWelcomeBubble] = useState(true);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastAnnouncementIdRef = useRef<number | null>(null);

  const currentPageHint = useMemo(() => {
    const p = location.pathname;
    if (p.startsWith('/farmer')) return t.agribot.pageHints.farmer;
    if (p.startsWith('/buyer')) return t.agribot.pageHints.buyer;
    if (p.startsWith('/admin')) return t.agribot.pageHints.admin;
    if (p.startsWith('/auth')) return t.agribot.pageHints.auth;
    return t.agribot.pageHints.home;
  }, [location.pathname, t.agribot.pageHints]);

  // Reset welcome messages when language changes so UI always reflects active language
  useEffect(() => {
    setMessages([
      {
        id: `greet-${language}`,
        sender: 'bot',
        text: `${t.agribot.greeting} ${t.agribot.introLine}`,
      },
      {
        id: `hint-${language}`,
        sender: 'bot',
        text: currentPageHint,
      },
    ]);
  }, [language, t.agribot.greeting, t.agribot.introLine, currentPageHint]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  // Handle external announcements (e.g., after harvest registration)
  useEffect(() => {
    if (
      pendingAnnouncement &&
      pendingAnnouncement.id !== lastAnnouncementIdRef.current
    ) {
      lastAnnouncementIdRef.current = pendingAnnouncement.id;
      setMessages((prev) => [
        ...prev,
        {
          id: `announce-${pendingAnnouncement.id}`,
          sender: 'bot',
          text: pendingAnnouncement.text,
        },
      ]);
      if (autoSpeak) {
        speak(pendingAnnouncement.text);
      }
    }
  }, [pendingAnnouncement, autoSpeak, speak]);

  const pushBotReply = (text: string) => {
    setMessages((prev) => [
      ...prev,
      { id: `bot-${Date.now()}-${Math.random()}`, sender: 'bot', text },
    ]);
    if (autoSpeak) {
      speak(text);
    }
  };

  const handleUrgentQuery = () => {
    const relevantLots =
      currentUser?.role === 'farmer'
        ? lots.filter((l) => l.farmerId === currentUser.id)
        : lots;
    const urgent = relevantLots.filter(
      (l) =>
        (l.status === 'available' || l.status === 'matched') &&
        (l.freshness.urgency === 'Critical' || l.freshness.urgency === 'High')
    );

    if (urgent.length === 0) {
      pushBotReply(t.agribot.responses.noUrgentProducts);
      return;
    }

    const summary = urgent
      .slice(0, 3)
      .map(
        (l) =>
          `${translateCropName(l.cropName)} (${l.quantityKg} ${t.common.kg}, ${translateFreshnessStage(
            l.freshness.stage
          )}, ${formatDuration(l.freshness.estimatedShelfLifeHours)})`
      )
      .join('; ');
    pushBotReply(`${t.agribot.responses.urgentProductsPrefix} ${summary}.`);
  };

  const handleBuyerMatchQuery = () => {
    const targetLots =
      currentUser?.role === 'farmer'
        ? lots.filter((l) => l.farmerId === currentUser.id)
        : lots;
    const sampleLot = targetLots[0];
    if (!sampleLot) {
      pushBotReply(t.agribot.responses.noMatchesYet);
      return;
    }
    const topMatch = matchBuyersForLot(sampleLot, users)[0];
    if (!topMatch) {
      pushBotReply(t.agribot.responses.noMatchesYet);
      return;
    }
    pushBotReply(
      `${t.agribot.responses.buyersSummaryPrefix} ${topMatch.organizationName} (${topMatch.totalScore}% ${t.matches.matchScoreLabel}) — ${topMatch.buyerLocation}.`
    );
  };

  const handleAlertsQuery = () => {
    const latest = myNotifications[0] ?? null;
    if (!latest) {
      pushBotReply(t.agribot.responses.noAlertsYet);
      return;
    }
    pushBotReply(
      `${t.agribot.responses.alertsSummaryPrefix} ${translateCropName(
        latest.cropName
      )} (${latest.quantityKg} ${t.common.kg}, ₹${latest.pricePerKg}${t.common.perKg}, ${latest.matchScore}%).`
    );
  };

  const startVoiceHarvestWizard = () => {
    setWizardStep('crop');
    setWizardDraft({});
    pushBotReply(t.agribot.responses.voiceWizardStart);
  };

  const processUserQuery = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, sender: 'user', text: trimmed },
    ]);

    // Step-by-step voice harvest wizard
    if (wizardStep === 'crop') {
      const crop = extractCropFromSpeech(trimmed);
      setWizardDraft((prev) => ({ ...prev, cropName: crop }));
      setWizardStep('quantity');
      pushBotReply(t.agribot.responses.voiceWizardAskQty);
      return;
    }
    if (wizardStep === 'quantity') {
      const qty = extractNumberFromSpeech(trimmed);
      if (!qty) {
        pushBotReply(t.agribot.responses.askTomatoKg);
        return;
      }
      setWizardDraft((prev) => ({ ...prev, quantityKg: qty }));
      setWizardStep('price');
      pushBotReply(t.agribot.responses.voiceWizardAskPrice);
      return;
    }
    if (wizardStep === 'price') {
      const price = extractNumberFromSpeech(trimmed);
      if (!price) {
        pushBotReply(t.agribot.responses.voiceWizardAskPrice);
        return;
      }
      setWizardDraft((prev) => ({ ...prev, pricePerKg: price }));
      setWizardStep('location');
      pushBotReply(t.agribot.responses.voiceWizardAskLocation);
      return;
    }
    if (wizardStep === 'location') {
      setWizardDraft((prev) => ({ ...prev, location: trimmed }));
      setWizardStep('harvestDate');
      pushBotReply(t.agribot.responses.voiceWizardAskDate);
      return;
    }
    if (wizardStep === 'harvestDate') {
      const parsedDate =
        extractDateFromSpeech(trimmed) ?? new Date().toISOString().split('T')[0];
      const finalDraft: VoiceHarvestDraft = {
        ...wizardDraft,
        harvestDate: parsedDate,
      };
      setWizardStep('idle');
      setWizardDraft(finalDraft);
      pushBotReply(t.agribot.responses.voiceWizardReady);
      navigate('/farmer');
      openHarvestWithDraft(finalDraft);
      return;
    }

    // Standard Q&A intent matching across multilingual keywords
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('how') ||
      lower.includes('guide') ||
      lower.includes('use') ||
      lower.includes('help') ||
      lower.includes('எப்படி') ||
      lower.includes('ఎలా') ||
      lower.includes('എങ്ങനെ') ||
      lower.includes('कैसे')
    ) {
      pushBotReply(t.agribot.responses.howToUse);
    } else if (
      lower.includes('register') ||
      lower.includes('harvest') ||
      lower.includes('add') ||
      lower.includes('அறுவடை') ||
      lower.includes('పంట') ||
      lower.includes('വിള') ||
      lower.includes('फसल')
    ) {
      pushBotReply(t.agribot.responses.nextButtonRegister);
    } else if (
      lower.includes('fresh') ||
      lower.includes('spoil') ||
      lower.includes('shelf') ||
      lower.includes('புத்துணர்ச்சி') ||
      lower.includes('తాజా') ||
      lower.includes('പുതുമ') ||
      lower.includes('ताज़')
    ) {
      pushBotReply(t.agribot.responses.freshnessHelp);
    } else if (
      lower.includes('urgent') ||
      lower.includes('fast') ||
      lower.includes('அவசர') ||
      lower.includes('అత్యవసర') ||
      lower.includes('അടിയന്തിര') ||
      lower.includes('जल्दी')
    ) {
      handleUrgentQuery();
    } else if (
      lower.includes('buyer') ||
      lower.includes('match') ||
      lower.includes('sell') ||
      lower.includes('வாங்குபவர்') ||
      lower.includes('కొనుగోలుదారు') ||
      lower.includes('വാങ്ങുന്ന') ||
      lower.includes('खरीदार')
    ) {
      handleBuyerMatchQuery();
    } else if (
      lower.includes('alert') ||
      lower.includes('notif') ||
      lower.includes('அறிவிப்பு') ||
      lower.includes('నోటిఫికేషన్') ||
      lower.includes('അറിയിപ്പ്') ||
      lower.includes('सूचना')
    ) {
      handleAlertsQuery();
    } else {
      pushBotReply(t.agribot.responses.fallbackAnswer);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim()) return;
    processUserQuery(inputValue);
    setInputValue('');
  };

  const handleVoiceTalkToBot = () => {
    if (isListening) {
      stopListening();
      return;
    }
    startListening({
      onFinalResult: (spoken) => {
        processUserQuery(spoken);
      },
    });
  };

  if (isDismissed) {
    return (
      <button
        type="button"
        onClick={() => {
          setIsDismissed(false);
          setIsOpen(true);
        }}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-800 shadow-lg transition hover:bg-emerald-50"
      >
        <MessageSquare className="h-4 w-4 text-brand-600" />
        {t.agribot.openButtonLabel}
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2">
      {/* Expanded Chat Window */}
      {isOpen && (
        <div
          className="flex max-h-[76vh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-2xl sm:w-96"
          role="dialog"
          aria-label={t.agribot.name}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-700 to-brand-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="rounded-2xl bg-white/95 p-0.5 shadow-sm">
                <AgriBotAvatar
                  size="sm"
                  isSpeaking={isSpeaking}
                  isListening={isListening}
                />
              </div>
              <div>
                <h3 className="text-sm font-extrabold leading-tight">
                  {t.agribot.name}
                </h3>
                <p className="text-[11px] text-emerald-100">
                  {t.agribot.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title={t.agribot.minimize}
                aria-label={t.agribot.minimize}
                className="rounded-lg p-1.5 text-emerald-50 hover:bg-white/15"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setIsOpen(false);
                  setIsDismissed(true);
                }}
                title={t.agribot.close}
                aria-label={t.agribot.close}
                className="rounded-lg p-1.5 text-emerald-50 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Voice Toolbar: Listen, Speak, Repeat, Stop */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 bg-emerald-50/70 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleVoiceTalkToBot}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  isListening
                    ? 'bg-rose-600 text-white'
                    : 'bg-brand-600 text-white hover:bg-brand-700'
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    {t.agribot.stopListenBtn}
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    {t.agribot.listenBtn}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const latestBot = [...messages]
                    .reverse()
                    .find((m) => m.sender === 'bot');
                  if (latestBot) speak(latestBot.text);
                }}
                disabled={isAudioLoading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {isAudioLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-brand-600" />
                )}
                {t.agribot.speakBtn}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (lastSpokenText) {
                    repeatLastSpoken();
                  } else {
                    const latestBot = [...messages]
                      .reverse()
                      .find((m) => m.sender === 'bot');
                    if (latestBot) speak(latestBot.text);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t.agribot.repeatBtn}
              </button>

              {(isSpeaking || isAudioLoading) && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900"
                >
                  <VolumeX className="h-3.5 w-3.5" />
                  {t.agribot.stopSpeakBtn}
                </button>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-600">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-brand-600"
              />
              Auto-Voice
            </label>
          </div>

          {/* Online audio loading indicator */}
          {isAudioLoading && (
            <div className="flex items-center gap-2 border-b border-indigo-100 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t.voice.audioLoadingStatus}
            </div>
          )}

          {/* Speech error / browser support fallback */}
          {voiceError && (
            <div className="flex items-start justify-between gap-2 border-b border-rose-100 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
              <span className="flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {voiceError}
              </span>
              <button
                type="button"
                onClick={clearVoiceError}
                className="font-bold underline"
              >
                {t.common.dismiss}
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50 p-3.5 scrollbar-thin">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${
                  msg.sender === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm sm:text-sm ${
                    msg.sender === 'user'
                      ? 'rounded-br-sm bg-brand-600 text-white'
                      : 'rounded-bl-sm border border-emerald-100 bg-white text-slate-800'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Farmer Quick Action Pills */}
          <div className="border-t border-slate-100 bg-white px-3 py-2">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t.agribot.quickActionsTitle}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => pushBotReply(t.agribot.responses.howToUse)}
                className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                {t.agribot.quickActions.guideWebsite}
              </button>
              <button
                type="button"
                onClick={startVoiceHarvestWizard}
                className="rounded-full border border-brand-600 bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-700"
              >
                {t.agribot.quickActions.voiceFillHarvest}
              </button>
              <button
                type="button"
                onClick={() => pushBotReply(t.agribot.responses.freshnessHelp)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {t.agribot.quickActions.explainFreshness}
              </button>
              <button
                type="button"
                onClick={handleUrgentQuery}
                className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              >
                {t.agribot.quickActions.checkUrgent}
              </button>
              <button
                type="button"
                onClick={handleBuyerMatchQuery}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {t.agribot.quickActions.findBuyers}
              </button>
              <button
                type="button"
                onClick={handleAlertsQuery}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {t.agribot.quickActions.readAlerts}
              </button>
            </div>
          </div>

          {/* Text + Mic Input Bar */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5"
          >
            <button
              type="button"
              onClick={handleVoiceTalkToBot}
              disabled={!isRecognitionSupported && !isListening}
              title={t.agribot.listenBtn}
              aria-label={t.agribot.listenBtn}
              className={`rounded-xl p-2 transition ${
                isListening
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-50 text-brand-700 hover:bg-emerald-100 disabled:opacity-40'
              }`}
            >
              {isListening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={t.agribot.inputPlaceholder}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-brand-600 focus:outline-none sm:text-sm"
            />
            <button
              type="submit"
              aria-label={t.agribot.sendBtn}
              className="rounded-xl bg-brand-600 p-2 text-white hover:bg-brand-700"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {/* Compact Speech Bubble Preview when closed */}
      {!isOpen && showWelcomeBubble && (
        <div className="hidden max-w-xs items-start gap-2 rounded-2xl border border-emerald-200 bg-white p-3 text-xs text-slate-700 shadow-lg sm:flex">
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="text-left font-medium hover:text-brand-700"
          >
            {t.agribot.greeting}
          </button>
          <button
            type="button"
            onClick={() => setShowWelcomeBubble(false)}
            aria-label={t.common.close}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Robot Trigger */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={t.agribot.openButtonLabel}
          className="group flex items-center gap-2 rounded-full border-2 border-emerald-500 bg-white p-1.5 pr-3.5 shadow-xl transition hover:scale-[1.03] hover:border-brand-600"
        >
          <AgriBotAvatar
            size="md"
            isSpeaking={isSpeaking}
            isListening={isListening}
          />
          <div className="text-left">
            <span className="block text-xs font-extrabold text-slate-900">
              {t.agribot.name}
            </span>
            <span className="block text-[10px] font-semibold text-brand-700">
              {t.agribot.openButtonLabel}
            </span>
          </div>
        </button>
      )}
    </div>
  );
};
