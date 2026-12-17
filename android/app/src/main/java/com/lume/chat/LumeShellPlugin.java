package com.lume.chat;

import android.graphics.Color;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Small native-shell helpers for Lume. SystemBars (Capacitor 9) only updates
 * system bar icon appearance, and keeps painting the system bar area with the
 * theme window background resolved at activity creation — which turns wrong
 * when the app's in-page theme switches (e.g. light system + dark app). This
 * plugin paints the decor view with the matching Lume canvas color.
 */
@CapacitorPlugin(name = "LumeShell")
public class LumeShellPlugin extends Plugin {

    @PluginMethod
    public void setBackground(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        String color = dark ? "#0A0A0E" : "#F7F7F8";
        getActivity().runOnUiThread(() -> getActivity().getWindow().getDecorView().setBackgroundColor(Color.parseColor(color)));
        call.resolve();
    }
}
