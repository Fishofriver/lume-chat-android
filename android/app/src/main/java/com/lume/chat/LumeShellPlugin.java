package com.lume.chat;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.WebSettings;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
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
    private ActivityResultLauncher<String> notificationPermissionLauncher;
    private PluginCall pendingNotificationCall;

    @Override
    public void load() {
        try {
            notificationPermissionLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.RequestPermission(),
                granted -> {
                    PluginCall pending = pendingNotificationCall;
                    pendingNotificationCall = null;
                    if (pending != null) {
                        JSObject result = new JSObject();
                        result.put("granted", Boolean.TRUE.equals(granted));
                        pending.resolve(result);
                    }
                }
            );
        } catch (Exception ignored) {
            notificationPermissionLauncher = null;
        }
    }

    @PluginMethod
    public void setBackground(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        String color = dark ? "#0A0A0E" : "#F7F7F8";
        getActivity().runOnUiThread(() -> getActivity().getWindow().getDecorView().setBackgroundColor(Color.parseColor(color)));
        call.resolve();
    }

    /** Only the desktop layout allows pinch-zoom; the phone layout stays fixed. */
    @PluginMethod
    public void setDesktopMode(PluginCall call) {
        boolean desktop = Boolean.TRUE.equals(call.getBoolean("desktop", false));
        getActivity().runOnUiThread(() -> {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setSupportZoom(desktop);
            settings.setBuiltInZoomControls(desktop);
            settings.setDisplayZoomControls(false);
        });
        call.resolve();
    }

    /** Horizontal system-gesture insets (dp/CSS px) so JS swipes can avoid the back edge. */
    @PluginMethod
    public void getSystemGestureInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            double density = getContext().getResources().getDisplayMetrics().density;
            int left = 0;
            int right = 0;
            int top = 0;
            int bottom = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && density > 0) {
                WindowInsets insets = getActivity().getWindow().getDecorView().getRootWindowInsets();
                if (insets != null) {
                    Insets gestures = insets.getInsets(WindowInsets.Type.systemGestures());
                    left = Math.round(gestures.left / (float) density);
                    right = Math.round(gestures.right / (float) density);
                    top = Math.round(gestures.top / (float) density);
                    bottom = Math.round(gestures.bottom / (float) density);
                }
            }
            result.put("left", left);
            result.put("right", right);
            result.put("top", top);
            result.put("bottom", bottom);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void openSystemSettings(PluginCall call) {
        String section = call.getString("section", "app");
        String packageName = getContext().getPackageName();
        Intent intent = null;
        try {
            if ("battery".equals(section)) {
                intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            } else if ("notifications".equals(section)) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, packageName);
            } else if ("autostart".equals(section)) {
                intent = autostartIntent(packageName);
            }
        } catch (Exception ignored) {
            intent = null;
        }
        if (intent == null) {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + packageName));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (ActivityNotFoundException error) {
            call.reject("无法打开系统设置页面。");
        }
    }

    private Intent autostartIntent(String packageName) {
        String[][] candidates = new String[][] {
            { "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity" },
            { "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity" },
            { "com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity" },
            { "com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity" },
            { "com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity" },
            { "com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity" },
            { "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity" },
            { "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager" },
            { "com.samsung.android.lool", "com.samsung.android.lool.activity.BatteryActivity" },
        };
        PackageManager manager = getContext().getPackageManager();
        for (String[] candidate : candidates) {
            Intent intent = new Intent().setComponent(new ComponentName(candidate[0], candidate[1]));
            if (manager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY) != null) {
                return intent;
            }
        }
        return null;
    }

    @PluginMethod
    public void batteryOptimizationStatus(PluginCall call) {
        PowerManager powerManager = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        boolean ignoring = powerManager != null
            && powerManager.isIgnoringBatteryOptimizations(getContext().getPackageName());
        JSObject result = new JSObject();
        result.put("ignoring", ignoring);
        result.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(result);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimization(PluginCall call) {
        JSObject result = new JSObject();
        PowerManager powerManager = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        if (powerManager != null && powerManager.isIgnoringBatteryOptimizations(getContext().getPackageName())) {
            result.put("ignoring", true);
            result.put("requested", false);
            call.resolve(result);
            return;
        }
        try {
            Intent intent = new Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            getActivity().startActivity(intent);
            result.put("ignoring", false);
            result.put("requested", true);
            call.resolve(result);
        } catch (Exception firstError) {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                result.put("ignoring", false);
                result.put("requested", false);
                call.resolve(result);
            } catch (Exception secondError) {
                call.reject("无法打开电池优化设置，请到系统设置中手动配置。");
            }
        }
    }

    @PluginMethod
    public void notificationPermissionStatus(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
        JSObject result = new JSObject();
        result.put("granted", granted);
        result.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(result);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        if (getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED) {
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        if (notificationPermissionLauncher == null) {
            call.reject("当前系统无法请求通知权限，请到系统设置中手动开启。");
            return;
        }
        if (pendingNotificationCall != null) {
            call.reject("已有一个通知权限请求正在进行。");
            return;
        }
        pendingNotificationCall = call;
        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS);
    }

    @PluginMethod
    public void startTaskNotification(PluginCall call) {
        String title = call.getString("title", "Lume 正在工作");
        String text = call.getString("text", "正在本机生成内容，请保持应用运行。");
        Context context = getContext();
        Intent intent = new Intent(context, LumeTaskService.class);
        intent.putExtra(LumeTaskService.EXTRA_TITLE, title);
        intent.putExtra(LumeTaskService.EXTRA_TEXT, text);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("无法启动后台生成通知：" + (error.getMessage() == null ? "未知错误" : error.getMessage()));
        }
    }

    @PluginMethod
    public void stopTaskNotification(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), LumeTaskService.class));
        } catch (Exception ignored) {
            /* The service may already be stopped. */
        }
        call.resolve();
    }
}
