package com.agripulse.app;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONException;

@CapacitorPlugin(name = "NativeTts")
public class NativeTtsPlugin extends Plugin {

    private static final String GOOGLE_TTS_PACKAGE = "com.google.android.tts";
    private static final long INIT_TIMEOUT_MS = 4500L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicLong utteranceCounter = new AtomicLong(0L);
    private final List<Runnable> pendingInitWaiters = new ArrayList<>();

    private TextToSpeech tts;
    private boolean isInitializing = false;
    private boolean isReady = false;
    private boolean initFailed = false;
    private String activeEnginePackage = "";
    private volatile String activeUtteranceId = null;

    @Override
    public void load() {
        super.load();
        initEngineIfNeeded(null);
    }

    @PluginMethod
    public void checkLanguage(PluginCall call) {
        List<String> locales = extractLocaleTags(call);
        if (locales.isEmpty()) {
            JSObject res = new JSObject();
            res.put("available", false);
            res.put("reason", "no_locale");
            call.resolve(res);
            return;
        }

        ensureTtsReady(
            () -> {
                LocaleResolution resolution = resolveBestLocale(locales);
                JSObject res = new JSObject();
                res.put("available", resolution.available);
                res.put("locale", resolution.matchedTag);
                res.put("reason", resolution.reason);
                res.put("engine", activeEnginePackage);
                call.resolve(res);
            },
            (err) -> {
                JSObject res = new JSObject();
                res.put("available", false);
                res.put("reason", "engine_unavailable");
                res.put("error", err);
                call.resolve(res);
            }
        );
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty()) {
            call.reject("Text to speak cannot be empty.", "INVALID_ARGUMENT");
            return;
        }

        List<String> locales = extractLocaleTags(call);
        if (locales.isEmpty()) {
            call.reject("A target locale is required.", "INVALID_ARGUMENT");
            return;
        }

        Double rateOpt = call.getDouble("rate", 0.95);
        Double pitchOpt = call.getDouble("pitch", 1.0);
        final float rate = rateOpt != null ? Math.max(0.25f, Math.min(2.0f, rateOpt.floatValue())) : 0.95f;
        final float pitch = pitchOpt != null ? Math.max(0.5f, Math.min(2.0f, pitchOpt.floatValue())) : 1.0f;

        ensureTtsReady(
            () -> {
                if (tts == null || !isReady) {
                    call.reject("Android Text-to-Speech engine is unavailable.", "ENGINE_UNAVAILABLE");
                    return;
                }

                LocaleResolution resolution = resolveBestLocale(locales);
                if (!resolution.available || resolution.locale == null) {
                    call.reject(
                        "Requested language voice data is not installed on this device.",
                        "VOICE_UNAVAILABLE"
                    );
                    return;
                }

                try {
                    tts.stop();

                    int langResult = tts.setLanguage(resolution.locale);
                    if (langResult < TextToSpeech.LANG_AVAILABLE) {
                        call.reject(
                            "Requested language voice is not supported by the active TTS engine.",
                            "VOICE_UNAVAILABLE"
                        );
                        return;
                    }

                    if (resolution.voice != null) {
                        try {
                            tts.setVoice(resolution.voice);
                        } catch (Exception voiceEx) {
                            Logger.warn(getLogTag(), "Could not bind specific voice, continuing with locale: " + voiceEx.getMessage());
                        }
                    }

                    tts.setSpeechRate(rate);
                    tts.setPitch(pitch);

                    String utteranceId = "agripulse-" + utteranceCounter.incrementAndGet();
                    activeUtteranceId = utteranceId;

                    Bundle params = new Bundle();
                    int speakCode = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
                    if (speakCode != TextToSpeech.SUCCESS) {
                        activeUtteranceId = null;
                        call.reject("Failed to queue speech in Android TTS engine.", "TTS_ERROR");
                        return;
                    }

                    JSObject result = new JSObject();
                    result.put("started", true);
                    result.put("utteranceId", utteranceId);
                    result.put("locale", resolution.matchedTag);
                    result.put("engine", activeEnginePackage);
                    call.resolve(result);
                } catch (Exception ex) {
                    activeUtteranceId = null;
                    call.reject("Android TTS playback error: " + ex.getMessage(), "TTS_ERROR", ex);
                }
            },
            (err) -> call.reject(err, "ENGINE_UNAVAILABLE")
        );
    }

    @PluginMethod
    public void stop(PluginCall call) {
        activeUtteranceId = null;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ex) {
                Logger.warn(getLogTag(), "Error stopping TTS: " + ex.getMessage());
            }
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        activeUtteranceId = null;
        pendingInitWaiters.clear();
        shutdownTtsInstance();
        super.handleOnDestroy();
    }

    private void ensureTtsReady(Runnable onReady, ErrorCallback onFailed) {
        mainHandler.post(() -> {
            if (isReady && tts != null) {
                onReady.run();
                return;
            }

            if (initFailed && !isInitializing) {
                initFailed = false;
            }

            final boolean[] completed = { false };
            Runnable waiter = () -> {
                if (completed[0]) return;
                completed[0] = true;
                if (isReady && tts != null) {
                    onReady.run();
                } else {
                    onFailed.onError("Android Speech Services could not be initialized.");
                }
            };

            pendingInitWaiters.add(waiter);
            mainHandler.postDelayed(
                () -> {
                    if (!completed[0]) {
                        completed[0] = true;
                        pendingInitWaiters.remove(waiter);
                        if (isReady && tts != null) {
                            onReady.run();
                        } else {
                            onFailed.onError("Timed out waiting for Android Speech Services.");
                        }
                    }
                },
                INIT_TIMEOUT_MS
            );

            if (!isInitializing) {
                initEngineIfNeeded(null);
            }
        });
    }

    private void initEngineIfNeeded(String forcedEnginePackage) {
        Context appContext = getContext() != null ? getContext().getApplicationContext() : null;
        if (appContext == null) {
            finishInit(false, "");
            return;
        }

        isInitializing = true;
        isReady = false;
        initFailed = false;
        shutdownTtsInstance();

        String preferredEngine = forcedEnginePackage;
        if (preferredEngine == null && isPackageInstalled(appContext, GOOGLE_TTS_PACKAGE)) {
            preferredEngine = GOOGLE_TTS_PACKAGE;
        }

        final String engineToTry = preferredEngine;
        TextToSpeech.OnInitListener listener = status ->
            mainHandler.post(() -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    attachUtteranceListener(tts);
                    String resolvedEngine = engineToTry != null ? engineToTry : safeDefaultEngine(tts);
                    finishInit(true, resolvedEngine);
                    return;
                }

                // If Google TTS specifically failed, fall back to the device default system engine
                if (engineToTry != null) {
                    Logger.warn(getLogTag(), "Engine " + engineToTry + " init failed; falling back to default system TTS.");
                    shutdownTtsInstance();
                    tts = new TextToSpeech(appContext, fallbackStatus ->
                        mainHandler.post(() -> {
                            if (fallbackStatus == TextToSpeech.SUCCESS && tts != null) {
                                attachUtteranceListener(tts);
                                finishInit(true, safeDefaultEngine(tts));
                            } else {
                                finishInit(false, "");
                            }
                        })
                    );
                    return;
                }

                finishInit(false, "");
            });

        try {
            if (engineToTry != null) {
                tts = new TextToSpeech(appContext, listener, engineToTry);
            } else {
                tts = new TextToSpeech(appContext, listener);
            }
        } catch (Exception ex) {
            Logger.error(getLogTag(), "Failed creating TextToSpeech instance", ex);
            finishInit(false, "");
        }
    }

    private void finishInit(boolean success, String enginePackage) {
        isInitializing = false;
        isReady = success;
        initFailed = !success;
        activeEnginePackage = enginePackage != null ? enginePackage : "";

        List<Runnable> waiters = new ArrayList<>(pendingInitWaiters);
        pendingInitWaiters.clear();
        for (Runnable waiter : waiters) {
            waiter.run();
        }
    }

    private void shutdownTtsInstance() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
                // Ignore cleanup failure
            }
            tts = null;
        }
    }

    private void attachUtteranceListener(TextToSpeech instance) {
        instance.setOnUtteranceProgressListener(
            new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId)) return;
                    JSObject data = new JSObject();
                    data.put("utteranceId", utteranceId);
                    mainHandler.post(() -> notifyListeners("ttsStart", data));
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId)) return;
                    activeUtteranceId = null;
                    JSObject data = new JSObject();
                    data.put("utteranceId", utteranceId);
                    mainHandler.post(() -> notifyListeners("ttsDone", data));
                }

                @Override
                public void onStop(String utteranceId, boolean interrupted) {
                    if (utteranceId == null || !utteranceId.equals(activeUtteranceId)) return;
                    activeUtteranceId = null;
                    JSObject data = new JSObject();
                    data.put("utteranceId", utteranceId);
                    data.put("interrupted", interrupted);
                    mainHandler.post(() -> notifyListeners("ttsStop", data));
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String utteranceId) {
                    emitTtsError(utteranceId, -1);
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    emitTtsError(utteranceId, errorCode);
                }
            }
        );
    }

    private void emitTtsError(String utteranceId, int errorCode) {
        if (utteranceId == null || !utteranceId.equals(activeUtteranceId)) return;
        activeUtteranceId = null;
        JSObject data = new JSObject();
        data.put("utteranceId", utteranceId);
        data.put("errorCode", errorCode);
        mainHandler.post(() -> notifyListeners("ttsError", data));
    }

    private LocaleResolution resolveBestLocale(List<String> candidateTags) {
        if (tts == null) {
            return new LocaleResolution(false, null, null, "", "engine_unavailable");
        }

        String lastReason = "not_supported";
        Set<Voice> allVoices = null;
        try {
            allVoices = tts.getVoices();
        } catch (Exception ignored) {
            allVoices = null;
        }

        for (String tag : candidateTags) {
            if (tag == null || tag.trim().isEmpty()) continue;
            Locale locale = Locale.forLanguageTag(tag.trim());
            int avail = tts.isLanguageAvailable(locale);

            if (avail == TextToSpeech.LANG_MISSING_DATA) {
                lastReason = "missing_data";
                continue;
            }
            if (avail < TextToSpeech.LANG_AVAILABLE) {
                continue;
            }

            VoiceSelection voiceCheck = selectInstalledVoice(allVoices, locale);
            if (voiceCheck.foundAnyForLocale && voiceCheck.installedVoice == null) {
                // Voices exist in registry for this language, but none are downloaded/installed
                lastReason = "missing_data";
                continue;
            }

            return new LocaleResolution(true, locale, voiceCheck.installedVoice, tag.trim(), "available");
        }

        return new LocaleResolution(false, null, null, candidateTags.get(0), lastReason);
    }

    private VoiceSelection selectInstalledVoice(Set<Voice> allVoices, Locale targetLocale) {
        if (allVoices == null || allVoices.isEmpty()) {
            return new VoiceSelection(false, null);
        }

        String targetLang = targetLocale.getLanguage().toLowerCase(Locale.ROOT);
        String targetCountry = targetLocale.getCountry().toLowerCase(Locale.ROOT);

        boolean foundAny = false;
        Voice bestOffline = null;
        Voice bestOnline = null;

        for (Voice voice : allVoices) {
            if (voice == null || voice.getLocale() == null) continue;
            String vLang = voice.getLocale().getLanguage().toLowerCase(Locale.ROOT);
            if (!vLang.equals(targetLang)) continue;

            if (!targetCountry.isEmpty()) {
                String vCountry = voice.getLocale().getCountry().toLowerCase(Locale.ROOT);
                if (!vCountry.isEmpty() && !vCountry.equals(targetCountry)) {
                    continue;
                }
            }

            foundAny = true;
            Set<String> features = voice.getFeatures();
            boolean notInstalled =
                features != null &&
                features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
            if (notInstalled) {
                continue;
            }

            if (!voice.isNetworkConnectionRequired()) {
                if (bestOffline == null || voice.getQuality() > bestOffline.getQuality()) {
                    bestOffline = voice;
                }
            } else {
                if (bestOnline == null || voice.getQuality() > bestOnline.getQuality()) {
                    bestOnline = voice;
                }
            }
        }

        return new VoiceSelection(foundAny, bestOffline != null ? bestOffline : bestOnline);
    }

    private List<String> extractLocaleTags(PluginCall call) {
        List<String> tags = new ArrayList<>();
        JSArray arr = call.getArray("locales");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    String val = arr.getString(i);
                    if (val != null && !val.trim().isEmpty()) {
                        tags.add(val.trim());
                    }
                } catch (JSONException ignored) {
                    // Skip malformed item
                }
            }
        }
        String single = call.getString("locale");
        if (tags.isEmpty() && single != null && !single.trim().isEmpty()) {
            tags.add(single.trim());
        }
        return tags;
    }

    private static boolean isPackageInstalled(Context context, String packageName) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.getPackageManager().getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(0)
                );
            } else {
                @SuppressWarnings("deprecation")
                Object unused = context.getPackageManager().getPackageInfo(packageName, 0);
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String safeDefaultEngine(TextToSpeech instance) {
        try {
            String engine = instance.getDefaultEngine();
            return engine != null ? engine : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private interface ErrorCallback {
        void onError(String message);
    }

    private static class VoiceSelection {
        final boolean foundAnyForLocale;
        final Voice installedVoice;

        VoiceSelection(boolean foundAnyForLocale, Voice installedVoice) {
            this.foundAnyForLocale = foundAnyForLocale;
            this.installedVoice = installedVoice;
        }
    }

    private static class LocaleResolution {
        final boolean available;
        final Locale locale;
        final Voice voice;
        final String matchedTag;
        final String reason;

        LocaleResolution(
            boolean available,
            Locale locale,
            Voice voice,
            String matchedTag,
            String reason
        ) {
            this.available = available;
            this.locale = locale;
            this.voice = voice;
            this.matchedTag = matchedTag;
            this.reason = reason;
        }
    }
}
