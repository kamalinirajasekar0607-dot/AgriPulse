package com.agripulse.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(
    name = "NativeSpeech",
    permissions = {
        @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone")
    }
)
public class NativeSpeechPlugin extends Plugin {

    private static final String MICROPHONE_ALIAS = "microphone";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SpeechRecognizer speechRecognizer;
    private boolean isListening = false;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        Context context = getContext();
        boolean available = context != null && SpeechRecognizer.isRecognitionAvailable(context);
        PermissionState permState = getPermissionState(MICROPHONE_ALIAS);

        JSObject result = new JSObject();
        result.put("available", available);
        result.put("permission", permState != null ? permState.toString() : PermissionState.PROMPT.toString());
        call.resolve(result);
    }

    @PluginMethod
    public void checkMicrophonePermission(PluginCall call) {
        PermissionState permState = getPermissionState(MICROPHONE_ALIAS);
        JSObject result = new JSObject();
        result.put("granted", permState == PermissionState.GRANTED);
        result.put("state", permState != null ? permState.toString() : PermissionState.PROMPT.toString());
        call.resolve(result);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState(MICROPHONE_ALIAS) == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            result.put("state", PermissionState.GRANTED.toString());
            call.resolve(result);
            return;
        }
        requestPermissionForAlias(MICROPHONE_ALIAS, call, "microphonePermissionCallback");
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (call == null) return;
        PermissionState permState = getPermissionState(MICROPHONE_ALIAS);
        boolean granted = permState == PermissionState.GRANTED;

        if ("startListening".equals(call.getMethodName())) {
            if (granted) {
                startRecognitionInternal(call);
            } else {
                boolean permanentlyDenied =
                    getActivity() != null &&
                    !ActivityCompat.shouldShowRequestPermissionRationale(
                        getActivity(),
                        Manifest.permission.RECORD_AUDIO
                    );
                JSObject data = new JSObject();
                data.put("permanentlyDenied", permanentlyDenied);
                call.reject("Microphone permission was denied.", "PERMISSION_DENIED", data);
            }
            return;
        }

        JSObject result = new JSObject();
        result.put("granted", granted);
        result.put("state", permState != null ? permState.toString() : PermissionState.DENIED.toString());
        call.resolve(result);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState(MICROPHONE_ALIAS) != PermissionState.GRANTED) {
            requestPermissionForAlias(MICROPHONE_ALIAS, call, "microphonePermissionCallback");
            return;
        }
        startRecognitionInternal(call);
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        mainHandler.post(() -> {
            if (speechRecognizer != null && isListening) {
                try {
                    speechRecognizer.stopListening();
                } catch (Exception ex) {
                    Logger.warn(getLogTag(), "Error stopping speech recognizer: " + ex.getMessage());
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancelListening(PluginCall call) {
        mainHandler.post(() -> {
            isListening = false;
            if (speechRecognizer != null) {
                try {
                    speechRecognizer.cancel();
                } catch (Exception ex) {
                    Logger.warn(getLogTag(), "Error cancelling speech recognizer: " + ex.getMessage());
                }
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(this::destroyRecognizer);
        super.handleOnDestroy();
    }

    private void startRecognitionInternal(PluginCall call) {
        final String locale = call.getString("locale", "en-US");
        mainHandler.post(() -> {
            Context context = getContext();
            if (context == null) {
                call.reject("Android context unavailable.", "RECOGNITION_UNAVAILABLE");
                return;
            }

            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                call.reject(
                    "Speech recognition service is not available on this device.",
                    "RECOGNITION_UNAVAILABLE"
                );
                return;
            }

            try {
                destroyRecognizer();

                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context);
                speechRecognizer.setRecognitionListener(
                    new RecognitionListener() {
                        @Override
                        public void onReadyForSpeech(Bundle params) {
                            isListening = true;
                            notifyListeners("speechStart", new JSObject());
                        }

                        @Override
                        public void onBeginningOfSpeech() {}

                        @Override
                        public void onRmsChanged(float rmsdB) {}

                        @Override
                        public void onBufferReceived(byte[] buffer) {}

                        @Override
                        public void onEndOfSpeech() {}

                        @Override
                        public void onError(int error) {
                            if (!isListening && error == SpeechRecognizer.ERROR_CLIENT) {
                                return;
                            }
                            isListening = false;

                            String code;
                            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                                code = "not-allowed";
                            } else if (
                                error == SpeechRecognizer.ERROR_NO_MATCH ||
                                error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                            ) {
                                code = "no-speech";
                            } else if (error == SpeechRecognizer.ERROR_CLIENT) {
                                code = "aborted";
                            } else if (
                                error == SpeechRecognizer.ERROR_NETWORK ||
                                error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
                            ) {
                                code = "network";
                            } else if (error == SpeechRecognizer.ERROR_AUDIO) {
                                code = "audio-capture";
                            } else {
                                code = "service-not-allowed";
                            }

                            JSObject errData = new JSObject();
                            errData.put("error", code);
                            errData.put("androidErrorCode", error);
                            notifyListeners("speechError", errData);
                            notifyListeners("speechEnd", new JSObject());
                        }

                        @Override
                        public void onResults(Bundle results) {
                            isListening = false;
                            String text = extractTopTranscript(results);
                            if (text != null && !text.isEmpty()) {
                                JSObject resData = new JSObject();
                                resData.put("text", text);
                                notifyListeners("speechResult", resData);
                            } else {
                                JSObject errData = new JSObject();
                                errData.put("error", "no-speech");
                                notifyListeners("speechError", errData);
                            }
                            notifyListeners("speechEnd", new JSObject());
                        }

                        @Override
                        public void onPartialResults(Bundle partialResults) {
                            String text = extractTopTranscript(partialResults);
                            if (text != null && !text.isEmpty()) {
                                JSObject resData = new JSObject();
                                resData.put("text", text);
                                notifyListeners("speechPartial", resData);
                            }
                        }

                        @Override
                        public void onEvent(int eventType, Bundle params) {}
                    }
                );

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                );
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());

                isListening = true;
                speechRecognizer.startListening(intent);

                JSObject started = new JSObject();
                started.put("started", true);
                started.put("locale", locale);
                call.resolve(started);
            } catch (Exception ex) {
                isListening = false;
                destroyRecognizer();
                call.reject(
                    "Unable to start Android speech recognition: " + ex.getMessage(),
                    "RECOGNITION_FAILED",
                    ex
                );
            }
        });
    }

    private void destroyRecognizer() {
        isListening = false;
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            } catch (Exception ignored) {
                // Ignore cleanup exceptions
            }
            speechRecognizer = null;
        }
    }

    private static String extractTopTranscript(Bundle bundle) {
        if (bundle == null) return null;
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return null;
        String top = matches.get(0);
        return top != null ? top.trim() : null;
    }
}
