package com.lume.chat;

import android.os.Bundle;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean jsBackAvailable = false;
    private OnBackPressedCallback backCallback;

    /**
     * JS calls this synchronously whenever its back-handler stack changes.
     * That lets the system back gesture decide immediately whether the app
     * handles it, instead of waiting for an async WebView JS round-trip.
     */
    public class LumeBackBridge {
        @JavascriptInterface
        public void setBackAvailable(boolean available) {
            jsBackAvailable = available;
            runOnUiThread(() -> {
                if (backCallback != null) {
                    backCallback.setEnabled(available);
                }
            });
        }
    }

    private void runUnhandledBack(OnBackPressedCallback callback) {
        if (bridge == null || bridge.getWebView() == null) {
            finish();
            return;
        }
        if (bridge.getWebView().canGoBack()) {
            bridge.getWebView().goBack();
        } else {
            callback.setEnabled(false);
            getOnBackPressedDispatcher().onBackPressed();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LumeHttpPlugin.class);
        registerPlugin(LumeShellPlugin.class);
        registerPlugin(LumeSecureStoragePlugin.class);
        registerPlugin(LumeFilesPlugin.class);
        registerPlugin(LumeExtensionsPlugin.class);
        super.onCreate(savedInstanceState);
        handleLaunchIntent(getIntent());
        EdgeToEdge.enable(this);
        if (bridge != null && bridge.getWebView() != null) {
            WebSettings webSettings = bridge.getWebView().getSettings();
            // The in-app "电脑版" switch only changes the viewport meta tag.
            // Android WebView ignores that width unless wide viewport support is
            // enabled, which is what makes the responsive desktop layout work.
            webSettings.setUseWideViewPort(true);
            webSettings.setLoadWithOverviewMode(true);
            // Phone layout is fixed; the desktop mode toggles zoom through
            // LumeShell.setDesktopMode().
            webSettings.setSupportZoom(false);
            webSettings.setBuiltInZoomControls(false);
            webSettings.setDisplayZoomControls(false);
            bridge.getWebView().addJavascriptInterface(new LumeBackBridge(), "LumeBackBridge");
        }
        backCallback = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null || bridge.getWebView() == null) {
                    finish();
                    return;
                }
                // This callback is enabled only while the current app content
                // (sidebar, dialogs, full-screen pages...) has registered a back
                // handler. The handler itself is the existing JS stack.
                bridge.getWebView().evaluateJavascript(
                    "(function(){try{return !!(window.__lumeHandleBack && window.__lumeHandleBack());}catch(e){return false;}})()",
                    value -> {
                        if ("true".equals(value)) return;
                        runUnhandledBack(this);
                    }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
        backCallback.setEnabled(jsBackAvailable);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLaunchIntent(intent);
    }

    private void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        SharedPreferences prefs = getSharedPreferences("lume_launch", MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        boolean changed = false;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                String shared = subject != null && !subject.trim().isEmpty()
                    ? subject.trim() + "\n" + text
                    : text;
                editor.putString("share_text", shared);
                changed = true;
            }
        }
        String shortcut = intent.getStringExtra("lume_shortcut");
        if (shortcut != null && !shortcut.trim().isEmpty()) {
            editor.putString("shortcut", shortcut);
            changed = true;
        }
        if (changed) {
            editor.apply();
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('lume-launch-action'))",
                    null
                );
            }
        }
    }
}
