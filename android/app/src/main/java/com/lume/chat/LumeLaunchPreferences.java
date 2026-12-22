package com.lume.chat;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;

/** Stores device-local startup choices that must be available before WebView loads. */
final class LumeLaunchPreferences {
    static final int LIGHT_CANVAS = 0xfff7f7f8;
    static final int DARK_CANVAS = 0xff0a0a0e;
    private static final String ENABLED = "animation_enabled";
    private static final String THEME = "theme";

    private LumeLaunchPreferences() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("lume_launch_appearance", Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context) {
        return preferences(context).getBoolean(ENABLED, true);
    }

    static void setEnabled(Context context, boolean enabled) {
        preferences(context).edit().putBoolean(ENABLED, enabled).apply();
    }

    static boolean isDark(Context context) {
        String theme = preferences(context).getString(THEME, "system");
        if ("dark".equals(theme)) return true;
        if ("light".equals(theme)) return false;
        return (context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    static void setTheme(Context context, String theme) {
        if ("light".equals(theme) || "dark".equals(theme) || "system".equals(theme)) {
            preferences(context).edit().putString(THEME, theme).apply();
        }
    }
}
