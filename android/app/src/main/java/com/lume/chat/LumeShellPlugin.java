package com.lume.chat;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.graphics.Insets;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.WindowInsets;
import android.webkit.WebSettings;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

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
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private volatile Call updateCall;
    private volatile boolean updateCancelled = false;
    private TextToSpeech textToSpeech;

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
        try {
            textToSpeech = new TextToSpeech(getContext(), status -> {
                if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                    textToSpeech.setLanguage(Locale.CHINA);
                }
            });
        } catch (Exception ignored) {
            textToSpeech = null;
        }
    }

    @PluginMethod
    public void setBackground(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        int color = dark ? LumeLaunchPreferences.DARK_CANVAS : LumeLaunchPreferences.LIGHT_CANVAS;
        LumeLaunchPreferences.setTheme(getContext(), call.getString("theme"));
        getActivity().runOnUiThread(() -> {
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).setShellBackground(color);
            } else {
                getActivity().getWindow().getDecorView().setBackgroundColor(color);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void getLaunchAnimation(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", LumeLaunchPreferences.isEnabled(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void setLaunchAnimation(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("Missing launch animation preference.");
            return;
        }
        LumeLaunchPreferences.setEnabled(getContext(), enabled);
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
            } else if ("install".equals(section) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + packageName)
                );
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

    private void emitUpdateProgress(String phase, long received, long total) {
        JSObject data = new JSObject();
        data.put("phase", phase);
        data.put("received", received);
        data.put("total", total);
        if (total > 0) {
            data.put("percent", Math.min(100, Math.round(received * 100.0 / total)));
        }
        notifyListeners("updateProgress", data);
    }

    private static String sha256Hex(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new java.io.FileInputStream(file)) {
            byte[] buffer = new byte[65536];
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) {
            hex.append(String.format(Locale.ROOT, "%02x", b));
        }
        return hex.toString();
    }

    private static String safeUpdateName(String fileName) {
        String safe = fileName == null ? "" : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.isEmpty()) safe = "lume-update.apk";
        if (!safe.toLowerCase(Locale.ROOT).endsWith(".apk")) safe = safe + ".apk";
        return safe;
    }

    @PluginMethod
    public void downloadUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.isEmpty()) {
            call.reject("缺少更新下载地址。");
            return;
        }
        String fileName = safeUpdateName(call.getString("fileName", "lume-update.apk"));
        String expectedSha = call.getString("sha256", "");
        Double expectedSize = call.getDouble("expectedBytes");
        long expectedBytes = expectedSize != null ? expectedSize.longValue() : 0;
        call.setKeepAlive(true);
        updateCancelled = false;
        updateExecutor.execute(() -> {
            File target = null;
            try {
                Request request = new Request.Builder()
                    .url(url)
                    .header("Accept", "application/octet-stream")
                    .build();
                OkHttpClient updateClient = new OkHttpClient.Builder()
                    .connectTimeout(15, TimeUnit.SECONDS)
                    .readTimeout(30, TimeUnit.SECONDS)
                    .retryOnConnectionFailure(true)
                    .build();
                Call httpCall = updateClient.newCall(request);
                updateCall = httpCall;
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建更新缓存目录");
                target = new File(dir, fileName);
                if (target.exists()) target.delete();
                long received = 0;
                long lastEmit = 0;
                try (Response response = httpCall.execute()) {
                    int status = response.code();
                    if (status < 200 || status >= 300) {
                        throw new IOException("下载失败（HTTP " + status + "）");
                    }
                    ResponseBody body = response.body();
                    if (body == null) throw new IOException("下载响应为空");
                    long total = expectedBytes > 0 ? expectedBytes : body.contentLength();
                    try (InputStream in = body.byteStream(); FileOutputStream out = new FileOutputStream(target)) {
                        byte[] buffer = new byte[65536];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            if (updateCancelled) throw new IOException("下载已取消");
                            out.write(buffer, 0, read);
                            received += read;
                            long now = System.currentTimeMillis();
                            if (now - lastEmit > 150) {
                                lastEmit = now;
                                emitUpdateProgress("downloading", received, total);
                            }
                        }
                    }
                }
                if (updateCancelled) throw new IOException("下载已取消");
                if (expectedBytes > 0 && received != expectedBytes) {
                    throw new IOException("安装包大小不匹配");
                }
                emitUpdateProgress("verifying", received, received);
                String actualSha = sha256Hex(target);
                boolean hasExpected = expectedSha != null && !expectedSha.trim().isEmpty();
                boolean verified = hasExpected && expectedSha.trim().equalsIgnoreCase(actualSha);
                if (hasExpected && !verified) {
                    throw new IOException("安装包校验失败（SHA-256 不匹配）");
                }
                JSObject done = new JSObject();
                done.put("phase", "done");
                done.put("received", received);
                done.put("total", received);
                done.put("percent", 100);
                done.put("fileName", fileName);
                done.put("filePath", target.getAbsolutePath());
                done.put("bytes", received);
                done.put("sha256", actualSha);
                done.put("verified", verified);
                notifyListeners("updateProgress", done);
                JSObject result = new JSObject();
                result.put("ok", true);
                result.put("fileName", fileName);
                result.put("filePath", target.getAbsolutePath());
                result.put("bytes", received);
                result.put("sha256", actualSha);
                result.put("verified", verified);
                call.resolve(result);
            } catch (Exception error) {
                if (target != null) target.delete();
                call.reject(error.getMessage() == null ? "下载更新失败" : error.getMessage());
            } finally {
                updateCall = null;
                try {
                    call.setKeepAlive(false);
                } catch (Exception ignored) {
                }
            }
        });
    }

    @PluginMethod
    public void cancelUpdateDownload(PluginCall call) {
        updateCancelled = true;
        Call running = updateCall;
        if (running != null) running.cancel();
        JSObject result = new JSObject();
        result.put("cancelled", true);
        call.resolve(result);
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.isEmpty()) {
            call.reject("缺少安装包路径。");
            return;
        }
        try {
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            File file = new File(filePath).getCanonicalFile();
            if (!file.getPath().startsWith(updatesDir.getCanonicalPath() + File.separator)
                || !file.getName().toLowerCase(Locale.ROOT).endsWith(".apk")
                || !file.isFile()) {
                call.reject("安装包文件无效。");
                return;
            }
            String packageName = getContext().getPackageName();
            JSObject result = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent permissionIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + packageName)
                );
                permissionIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(permissionIntent);
                result.put("needsPermission", true);
                result.put("started", false);
                call.resolve(result);
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), packageName + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(intent);
            result.put("needsPermission", false);
            result.put("started", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("无法启动安装：" + (error.getMessage() == null ? "未知错误" : error.getMessage()));
        }
    }

    @PluginMethod
    public void consumeLaunchAction(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("lume_launch", Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        String shareText = prefs.getString("share_text", null);
        if (shareText != null) {
            result.put("type", "share");
            result.put("text", shareText);
            prefs.edit().remove("share_text").apply();
            call.resolve(result);
            return;
        }
        String shortcut = prefs.getString("shortcut", null);
        if (shortcut != null) {
            result.put("type", shortcut);
            prefs.edit().remove("shortcut").apply();
            call.resolve(result);
            return;
        }
        result.put("type", "none");
        call.resolve(result);
    }

    @PluginMethod
    public void speakText(PluginCall call) {
        String text = call.getString("text", "");
        JSObject result = new JSObject();
        if (text == null || text.trim().isEmpty() || textToSpeech == null) {
            result.put("speaking", false);
            call.resolve(result);
            return;
        }
        int status = textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lume-message");
        result.put("speaking", status == TextToSpeech.SUCCESS);
        call.resolve(result);
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (textToSpeech != null) textToSpeech.stop();
        JSObject result = new JSObject();
        result.put("speaking", false);
        call.resolve(result);
    }
}
