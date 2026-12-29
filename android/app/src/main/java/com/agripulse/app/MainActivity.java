package com.agripulse.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;
import java.util.List;

public class MainActivity extends BridgeActivity {

    private PermissionRequest pendingWebAudioRequest;
    private ActivityResultLauncher<String> audioPermissionLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        audioPermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            isGranted -> {
                PermissionRequest pending = pendingWebAudioRequest;
                pendingWebAudioRequest = null;
                if (pending == null) return;

                runOnUiThread(() -> {
                    if (isGranted) {
                        pending.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                    } else {
                        pending.deny();
                    }
                });
            }
        );

        registerPlugin(NativeTtsPlugin.class);
        registerPlugin(NativeSpeechPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().setWebChromeClient(
                new BridgeWebChromeClient(this.bridge) {
                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        if (request == null || request.getResources() == null) {
                            return;
                        }
                        if (!isTrustedAppOrigin(request.getOrigin())) {
                            request.deny();
                            return;
                        }

                        List<String> requested = Arrays.asList(request.getResources());
                        if (!requested.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                            // Grant only microphone capture when requested; deny unexpected resources.
                            request.deny();
                            return;
                        }

                        boolean hasAudioPermission =
                            ContextCompat.checkSelfPermission(
                                MainActivity.this,
                                Manifest.permission.RECORD_AUDIO
                            ) == PackageManager.PERMISSION_GRANTED;

                        if (hasAudioPermission) {
                            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                            return;
                        }

                        if (pendingWebAudioRequest != null) {
                            pendingWebAudioRequest.deny();
                        }
                        pendingWebAudioRequest = request;
                        audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO);
                    }
                }
            );
        }
    }

    @Override
    public void onDestroy() {
        if (pendingWebAudioRequest != null) {
            pendingWebAudioRequest.deny();
            pendingWebAudioRequest = null;
        }
        super.onDestroy();
    }

    private boolean isTrustedAppOrigin(Uri origin) {
        if (origin == null || this.bridge == null) return false;
        String localUrl = this.bridge.getLocalUrl();
        if (localUrl == null) return false;

        Uri appOrigin = Uri.parse(localUrl);
        if (
            origin.getScheme() == null ||
            origin.getHost() == null ||
            appOrigin.getScheme() == null ||
            appOrigin.getHost() == null
        ) {
            return false;
        }

        return (
            appOrigin.getScheme().equalsIgnoreCase(origin.getScheme()) &&
            appOrigin.getHost().equalsIgnoreCase(origin.getHost()) &&
            effectivePort(appOrigin) == effectivePort(origin)
        );
    }

    private static int effectivePort(Uri uri) {
        int port = uri.getPort();
        if (port != -1) return port;
        if ("https".equalsIgnoreCase(uri.getScheme())) return 443;
        if ("http".equalsIgnoreCase(uri.getScheme())) return 80;
        return -1;
    }
}
