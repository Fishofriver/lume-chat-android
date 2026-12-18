package com.lume.chat;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LumeHttpPlugin.class);
        registerPlugin(LumeShellPlugin.class);
        registerPlugin(LumeSecureStoragePlugin.class);
        registerPlugin(LumeFilesPlugin.class);
        registerPlugin(LumeExtensionsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge != null && bridge.getWebView() != null) {
            WebSettings webSettings = bridge.getWebView().getSettings();
            // The in-app "电脑版" switch only changes the viewport meta tag.
            // Android WebView ignores that width unless wide viewport support is
            // enabled, which is what makes the responsive desktop layout work.
            webSettings.setUseWideViewPort(true);
            webSettings.setLoadWithOverviewMode(true);
            webSettings.setSupportZoom(true);
            webSettings.setBuiltInZoomControls(true);
            webSettings.setDisplayZoomControls(false);
        }
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null || bridge.getWebView() == null) {
                    finish();
                    return;
                }
                bridge.getWebView().evaluateJavascript(
                    "(function(){try{return !!(window.__lumeHandleBack && window.__lumeHandleBack());}catch(e){return false;}})()",
                    value -> {
                        if ("true".equals(value)) return;
                        if (bridge.getWebView().canGoBack()) {
                            bridge.getWebView().goBack();
                        } else {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                        }
                    }
                );
            }
        });
    }
}
