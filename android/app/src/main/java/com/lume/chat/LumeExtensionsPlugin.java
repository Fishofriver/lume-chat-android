package com.lume.chat;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.OpenableColumns;
import android.system.Os;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.LinkOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import okhttp3.Call;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Installs and manages Lume capability plugins. Plugin metadata is verified
 * against the embedded Ed25519 public key; packages are verified by SHA-256 and
 * a signature over that digest before they are unpacked. The virtual runtime
 * plugin ships a minimal Ubuntu rootfs which is executed through PRoot using
 * the binaries packaged in jniLibs. No arbitrary shell/command is exposed.
 */
@CapacitorPlugin(name = "LumeExtensions")
public class LumeExtensionsPlugin extends Plugin {
    private static final String TAG = "LumeExtensions";
    private static final String APP_VERSION = "1.1.1";
    private static final String PUBLIC_KEY_B64 = "Kq5liwoM/Z050Tyt7hVmzWpXkO/oQ5k2ynjThV+Bp/4=";
    private static final String RUNTIME_PLUGIN_ID = "lume.runtime.linux";
    private static final String OFFICE_PLUGIN_ID = "lume.office.libreoffice";
    private static final String RUNTIME_BINARY = "libproot.so";
    private static final String RUNTIME_LOADER = "libproot_loader.so";
    private static final long MAX_INDEX_BYTES = 4L * 1024L * 1024L;
    private static final long MAX_PACKAGE_BYTES = 600L * 1024L * 1024L;
    private static final long MAX_INSTALLED_BYTES = 2500L * 1024L * 1024L;
    private static final long MIN_FREE_BYTES = 96L * 1024L * 1024L;
    private static final long MAX_COMPOSE_SPEC_BYTES = 32L * 1024L * 1024L;
    private static final long MAX_PLUGIN_JSON_BYTES = 1024L * 1024L;
    private static final Pattern VERSION_PATTERN = Pattern.compile("(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?");
    private static final Pattern DEPENDENCY_PATTERN = Pattern.compile("^\\s*([A-Za-z0-9._-]+)(?:\\s*>=\\s*([0-9]+(?:\\.[0-9]+)*))?\\s*$");
    private static final Set<String> OFFICE_TARGETS = new HashSet<>(
        Arrays.asList("pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "txt", "csv", "html")
    );
    private static final Set<String> OFFICE_INPUT_EXTENSIONS = new HashSet<>(
        Arrays.asList("pdf", "docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "ods", "odp", "rtf", "txt", "csv", "html", "htm")
    );

    private static final Object STATE_LOCK = new Object();
    private static final Object OFFICE_LOCK = new Object();
    private final Object officeRootLock = new Object();

    private final OkHttpClient http = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .followRedirects(true)
        .followSslRedirects(true)
        .build();
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Set<String> cancelled = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final Set<String> installing = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private volatile Call downloadCall;
    private volatile JSONArray verifiedPlugins;
    private volatile String verifiedIndexUrl = "";

    private static final class CancelledException extends IOException {
        CancelledException() {
            super("已取消");
        }
    }

    private static final class ProcessResult {
        int exitCode;
        long durationMs;
        String output = "";
        boolean timedOut;
    }

    // ---------------------------------------------------------------- state

    private File pluginsRoot() {
        File dir = new File(getContext().getFilesDir(), "plugins");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File downloadsDir() {
        File dir = new File(pluginsRoot(), ".downloads");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File stateFile() {
        return new File(pluginsRoot(), "installed.json");
    }

    private JSONObject loadState() {
        File file = stateFile();
        if (!file.isFile()) {
            JSONObject empty = new JSONObject();
            try {
                empty.put("version", 1);
                empty.put("plugins", new JSONArray());
            } catch (JSONException ignored) {
            }
            return empty;
        }
        try {
            String raw = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            JSONObject state = new JSONObject(raw);
            if (state.optJSONArray("plugins") == null) state.put("plugins", new JSONArray());
            return state;
        } catch (Exception e) {
            JSONObject empty = new JSONObject();
            try {
                empty.put("version", 1);
                empty.put("plugins", new JSONArray());
            } catch (JSONException ignored) {
            }
            return empty;
        }
    }

    private void saveState(JSONObject state) throws IOException {
        File tmp = new File(pluginsRoot(), "installed.json.tmp");
        try {
            byte[] data = state.toString().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(data);
                out.flush();
                out.getFD().sync();
            }
            if (!tmp.renameTo(stateFile())) {
                // renameTo may fail on some file systems when the destination exists.
                if (stateFile().exists()) stateFile().delete();
                if (!tmp.renameTo(stateFile())) throw new IOException("无法保存插件安装状态");
            }
        } catch (IOException e) {
            if (tmp.exists()) tmp.delete();
            throw e;
        }
    }

    private static JSONArray pluginsOf(JSONObject state) {
        JSONArray arr = state.optJSONArray("plugins");
        return arr != null ? arr : new JSONArray();
    }

    private static JSONObject findEntry(JSONObject state, String id) {
        JSONArray arr = pluginsOf(state);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject entry = arr.optJSONObject(i);
            if (entry == null) continue;
            JSONObject manifest = entry.optJSONObject("manifest");
            if (manifest != null && id.equals(manifest.optString("id"))) return entry;
        }
        return null;
    }

    private static void putEntry(JSONObject state, String id, JSONObject entry) throws JSONException {
        JSONArray arr = pluginsOf(state);
        JSONArray next = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject existing = arr.optJSONObject(i);
            if (existing == null) continue;
            JSONObject manifest = existing.optJSONObject("manifest");
            if (manifest != null && id.equals(manifest.optString("id"))) continue;
            next.put(existing);
        }
        next.put(entry);
        state.put("plugins", next);
    }

    private static void removeEntry(JSONObject state, String id) throws JSONException {
        JSONArray arr = pluginsOf(state);
        JSONArray next = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject existing = arr.optJSONObject(i);
            if (existing == null) continue;
            JSONObject manifest = existing.optJSONObject("manifest");
            if (manifest != null && id.equals(manifest.optString("id"))) continue;
            next.put(existing);
        }
        state.put("plugins", next);
    }

    private static String safePluginId(String id) {
        if (id == null || id.isEmpty() || !id.matches("[a-z0-9][a-z0-9._-]{0,63}")) {
            throw new IllegalArgumentException("插件 ID 无效");
        }
        return id;
    }

    private File pluginDir(String id) {
        return new File(pluginsRoot(), safePluginId(id));
    }

    private static String messageOf(Throwable t) {
        if (t instanceof CancelledException) return "已取消";
        String msg = t.getMessage();
        if (msg == null || msg.trim().isEmpty()) msg = t.getClass().getSimpleName();
        if (msg.length() > 300) msg = msg.substring(0, 300);
        return msg;
    }

    private static String dependencyId(String spec) {
        if (spec == null) return "";
        Matcher m = DEPENDENCY_PATTERN.matcher(spec);
        return m.matches() ? m.group(1) : spec.trim();
    }

    private static String dependencyMinVersion(String spec) {
        if (spec == null) return "";
        Matcher m = DEPENDENCY_PATTERN.matcher(spec);
        if (m.matches() && m.group(2) != null) return m.group(2);
        return "";
    }

    private static String safeFileName(String input) {
        String cleaned = input == null ? "download" : input.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty()) cleaned = "download";
        if (cleaned.length() > 80) cleaned = cleaned.substring(0, 80);
        return cleaned;
    }

    // ---------------------------------------------------------- native helpers

    private void startTaskNotification(String title, String text) {
        try {
            Context context = getContext();
            Intent intent = new Intent(context, LumeTaskService.class);
            intent.putExtra(LumeTaskService.EXTRA_TITLE, title);
            intent.putExtra(LumeTaskService.EXTRA_TEXT, text);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    private void stopTaskNotification() {
        try {
            getContext().stopService(new Intent(getContext(), LumeTaskService.class));
        } catch (Exception ignored) {
        }
    }

    private static byte[] readLimited(InputStream in, long maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        long total = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > maxBytes) throw new IOException("响应内容过大");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return toHex(md.digest(data));
    }

    private static byte[] sha256(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return md.digest();
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private static byte[] hexToBytes(String hex) {
        String clean = hex == null ? "" : hex.trim().toLowerCase(Locale.US);
        if (clean.startsWith("0x")) clean = clean.substring(2);
        if (clean.length() != 64 || !clean.matches("[0-9a-f]{64}")) return null;
        byte[] out = new byte[32];
        for (int i = 0; i < 32; i++) {
            out[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    private static boolean deleteRecursive(File file) {
        if (file == null) return true;
        try {
            // Delete symlinks first: a dangling symlink reports exists() == false,
            // and leaving it behind would make the parent directory undeletable.
            if (Files.isSymbolicLink(file.toPath())) return file.delete();
        } catch (Exception ignored) {
        }
        if (!file.exists()) return true;
        if (file.isFile()) return file.delete();
        // Rootfs directories may preserve read-only modes from the tarball;
        // make each directory writable before removing its entries.
        try {
            Os.chmod(file.getAbsolutePath(), 0700);
        } catch (Exception ignored) {
        }
        File[] children = file.listFiles();
        boolean ok = true;
        if (children != null) {
            for (File child : children) ok = deleteRecursive(child) && ok;
        }
        return file.delete() && ok;
    }

    private static long dirSize(File file) {
        if (file == null || !file.exists()) return 0;
        try {
            if (Files.isSymbolicLink(file.toPath())) return 0;
        } catch (Exception ignored) {
        }
        if (file.isFile()) return file.length();
        long total = 0;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) total += dirSize(child);
        }
        return total;
    }

    private static String abiFromSupported(String abi) {
        if (abi == null) return "";
        if (abi.startsWith("arm64")) return "arm64";
        if (abi.startsWith("x86_64")) return "x86_64";
        if (abi.startsWith("x86")) return "x86";
        if (abi.startsWith("armeabi")) return "arm";
        return abi;
    }

    private String deviceAbi() {
        String[] abis = Build.SUPPORTED_ABIS;
        return abis.length > 0 ? abiFromSupported(abis[0]) : "";
    }

    private static int compareVersions(String a, String b) {
        String left = a == null ? "0" : a.trim();
        String right = b == null ? "0" : b.trim();
        if (left.startsWith("v")) left = left.substring(1);
        if (right.startsWith("v")) right = right.substring(1);
        String leftCore = left.split("[-+]", 2)[0];
        String rightCore = right.split("[-+]", 2)[0];
        String[] lp = leftCore.split("\\.");
        String[] rp = rightCore.split("\\.");
        int count = Math.max(lp.length, rp.length);
        for (int i = 0; i < count; i++) {
            int l = 0;
            int r = 0;
            try {
                l = i < lp.length ? Integer.parseInt(lp[i]) : 0;
            } catch (NumberFormatException ignored) {
            }
            try {
                r = i < rp.length ? Integer.parseInt(rp[i]) : 0;
            } catch (NumberFormatException ignored) {
            }
            if (l != r) return l < r ? -1 : 1;
        }
        boolean leftPre = left.contains("-");
        boolean rightPre = right.contains("-");
        if (leftPre != rightPre) return leftPre ? -1 : 1;
        if (leftPre) return left.compareTo(right);
        return 0;
    }

    // --------------------------------------------------------- index handling

    private JSObject fetchIndexInternal(String indexUrl, String token) throws Exception {
        if (indexUrl == null || indexUrl.trim().isEmpty()) {
            throw new IOException("尚未配置插件索引地址");
        }
        String url = indexUrl.trim();
        Request.Builder builder = new Request.Builder()
            .url(url)
            .header("Accept", "application/json");
        if (token != null && !token.trim().isEmpty()) {
            builder.header("Authorization", "Bearer " + token.trim());
        }
        try (Response response = http.newCall(builder.build()).execute()) {
            if (!response.isSuccessful()) {
                throw new IOException("无法获取插件索引（HTTP " + response.code() + "）");
            }
            ResponseBody body = response.body();
            if (body == null) throw new IOException("插件索引响应为空");
            byte[] raw = readLimited(body.byteStream(), MAX_INDEX_BYTES);
            JSONObject wrapper = new JSONObject(new String(raw, StandardCharsets.UTF_8));
            String payloadB64 = wrapper.optString("payload", "");
            String signatureB64 = wrapper.optString("signature", "");
            if (payloadB64.isEmpty() || signatureB64.isEmpty()) {
                throw new IOException("插件索引格式无效");
            }
            byte[] payloadBytes;
            byte[] signatureBytes;
            try {
                payloadBytes = Base64.decode(payloadB64, Base64.DEFAULT);
                signatureBytes = Base64.decode(signatureB64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                throw new IOException("插件索引编码无效");
            }
            byte[] publicKey = Base64.decode(PUBLIC_KEY_B64, Base64.DEFAULT);
            if (!Ed25519.verify(payloadBytes, signatureBytes, publicKey)) {
                throw new IOException("插件索引签名校验失败");
            }
            JSONObject payload = new JSONObject(new String(payloadBytes, StandardCharsets.UTF_8));
            if (payload.optInt("version", 0) != 1) {
                throw new IOException("插件索引版本不受支持");
            }
            JSONArray plugins = payload.optJSONArray("plugins");
            if (plugins == null) throw new IOException("插件索引缺少插件列表");
            verifiedPlugins = plugins;
            verifiedIndexUrl = url;
            JSObject result = new JSObject();
            result.put("plugins", new JSArray(plugins.toString()));
            result.put("generatedAt", payload.optString("generatedAt", ""));
            result.put("indexUrl", url);
            return result;
        }
    }

    @PluginMethod
    public void fetchIndex(PluginCall call) {
        String url = call.getString("url", "");
        String token = call.getString("token", "");
        executor.execute(() -> {
            try {
                call.resolve(fetchIndexInternal(url, token));
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
        });
    }

    // ------------------------------------------------------------- installed

    private JSObject installedInfo(JSONObject entry) throws JSONException {
        JSONObject manifest = entry.optJSONObject("manifest");
        if (manifest == null) manifest = new JSONObject();
        JSObject info = JSObject.fromJSONObject(manifest);
        info.put("installedAt", entry.optLong("installedAt", 0));
        info.put("sizeOnDisk", entry.optLong("sizeOnDisk", 0));
        info.put("enabled", entry.optBoolean("enabled", true));
        info.put("local", entry.optBoolean("local", false));
        info.put("localSha256", entry.optString("localSha256", ""));
        JSONObject previous = entry.optJSONObject("previous");
        if (previous != null) {
            JSONObject pm = previous.optJSONObject("manifest");
            if (pm != null) info.put("previousVersion", pm.optString("version", ""));
        }
        return info;
    }

    @PluginMethod
    public void listInstalled(PluginCall call) {
        try {
            synchronized (STATE_LOCK) {
                JSONObject state = loadState();
                JSONArray arr = pluginsOf(state);
                JSArray result = new JSArray();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject entry = arr.optJSONObject(i);
                    if (entry == null) continue;
                    JSONObject manifest = entry.optJSONObject("manifest");
                    if (manifest == null) continue;
                    String id = manifest.optString("id", "");
                    File current = new File(pluginDir(id), "current");
                    if (!current.isDirectory()) continue;
                    result.put(installedInfo(entry));
                }
                JSObject out = new JSObject();
                out.put("plugins", result);
                call.resolve(out);
            }
        } catch (Exception e) {
            call.reject(messageOf(e));
        }
    }

    @PluginMethod
    public void setPluginEnabled(PluginCall call) {
        try {
            String id = safePluginId(call.getString("id", ""));
            boolean enabled = call.getBoolean("enabled", true);
            JSObject info;
            synchronized (STATE_LOCK) {
                JSONObject state = loadState();
                JSONObject entry = findEntry(state, id);
                if (entry == null) throw new IOException("插件未安装");
                if (!enabled) {
                    if (RUNTIME_PLUGIN_ID.equals(id)) {
                        List<String> enabledDependents = new ArrayList<>();
                        JSONArray arr = pluginsOf(state);
                        for (int i = 0; i < arr.length(); i++) {
                            JSONObject other = arr.optJSONObject(i);
                            if (other == null) continue;
                            JSONObject manifest = other.optJSONObject("manifest");
                            if (manifest == null || id.equals(manifest.optString("id"))) continue;
                            if (!other.optBoolean("enabled", true)) continue;
                            JSONArray deps = manifest.optJSONArray("dependencies");
                            if (deps == null) continue;
                            for (int j = 0; j < deps.length(); j++) {
                                if (id.equals(dependencyId(deps.optString(j, "")))) {
                                    enabledDependents.add(manifest.optString("name", manifest.optString("id")));
                                    break;
                                }
                            }
                        }
                        if (!enabledDependents.isEmpty()) {
                            throw new IOException("存在正在使用它的插件，请先停用：" + String.join("、", enabledDependents));
                        }
                    }
                } else if (OFFICE_PLUGIN_ID.equals(id)) {
                    JSONObject runtimeEntry = findEntry(state, RUNTIME_PLUGIN_ID);
                    if (runtimeEntry == null) throw new IOException("需要先安装虚拟运行环境");
                    if (!runtimeEntry.optBoolean("enabled", true)) throw new IOException("请先启用虚拟运行环境");
                }
                entry.put("enabled", enabled);
                saveState(state);
                info = installedInfo(entry);
            }
            call.resolve(info);
        } catch (Exception e) {
            call.reject(messageOf(e));
        }
    }

    @PluginMethod
    public void getStorageInfo(PluginCall call) {
        try {
            StatFs stat = new StatFs(pluginsRoot().getAbsolutePath());
            JSObject out = new JSObject();
            out.put("freeBytes", stat.getAvailableBytes());
            out.put("totalBytes", stat.getTotalBytes());
            out.put("pluginsBytes", dirSize(pluginsRoot()));
            out.put("abi", deviceAbi());
            out.put("appVersion", APP_VERSION);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(messageOf(e));
        }
    }

    @PluginMethod
    public void deviceAbi(PluginCall call) {
        JSObject out = new JSObject();
        out.put("abi", deviceAbi());
        JSArray abis = new JSArray();
        for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
        out.put("abis", abis);
        call.resolve(out);
    }

    // ------------------------------------------------------------- download

    private void emitProgress(JSONObject data) {
        try {
            notifyListeners("downloadProgress", JSObject.fromJSONObject(data));
        } catch (Exception ignored) {
        }
    }

    private void emitProgress(String pluginId, String phase, long received, long total) {
        try {
            JSONObject data = new JSONObject();
            data.put("pluginId", pluginId);
            data.put("phase", phase);
            data.put("received", received);
            data.put("total", total);
            if (total > 0) data.put("percent", (int) Math.min(100L, Math.max(0L, received * 100L / total)));
            emitProgress(data);
        } catch (JSONException ignored) {
        }
    }

    private void checkCancelled(String id) throws CancelledException {
        if (cancelled.contains(id)) throw new CancelledException();
    }

    private void downloadTo(String url, File part, long total, String token, String pluginId) throws IOException {
        long existing = part.isFile() ? part.length() : 0;
        if (existing > total) {
            part.delete();
            existing = 0;
        }
        if (existing == total && total > 0) return;

        Request.Builder builder = new Request.Builder().url(url).header("Accept", "*/*");
        if (token != null && !token.trim().isEmpty()) {
            builder.header("Authorization", "Bearer " + token.trim());
        }
        if (existing > 0) builder.header("Range", "bytes=" + existing + "-");
        Call request = http.newCall(builder.build());
        downloadCall = request;
        try (Response response = request.execute()) {
            if (!response.isSuccessful()) {
                if (response.code() == 416 && existing >= total) return;
                throw new IOException("下载失败（HTTP " + response.code() + "）");
            }
            if (existing > 0 && response.code() == 200) existing = 0;
            ResponseBody body = response.body();
            if (body == null) throw new IOException("下载响应为空");
            long received = existing;
            long lastEmit = 0;
            emitProgress(pluginId, "downloading", received, total);
            try (InputStream in = body.byteStream();
                 RandomAccessFile raf = new RandomAccessFile(part, "rw")) {
                raf.setLength(existing);
                raf.seek(existing);
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    checkCancelled(pluginId);
                    raf.write(buf, 0, n);
                    received += n;
                    if (received > total) throw new IOException("下载内容超出声明大小");
                    long now = System.currentTimeMillis();
                    if (now - lastEmit > 150) {
                        lastEmit = now;
                        emitProgress(pluginId, "downloading", received, total);
                    }
                }
            }
            if (received != total) {
                throw new IOException("下载未完成，可继续重试");
            }
            emitProgress(pluginId, "downloading", received, total);
        } catch (CancelledException e) {
            throw e;
        } finally {
            downloadCall = null;
        }
    }

    private boolean verifyPackage(File part, byte[] expectedDigest, String expectedSignature) {
        try {
            byte[] digest = sha256(part);
            if (expectedDigest == null || !Arrays.equals(digest, expectedDigest)) return false;
            if (expectedSignature == null || expectedSignature.trim().isEmpty()) return false;
            byte[] signature = Base64.decode(expectedSignature.trim(), Base64.DEFAULT);
            byte[] publicKey = Base64.decode(PUBLIC_KEY_B64, Base64.DEFAULT);
            return Ed25519.verify(digest, signature, publicKey);
        } catch (Exception e) {
            return false;
        }
    }

    private String resolveUrl(String base, String relative) {
        if (relative == null) return "";
        String value = relative.trim();
        if (value.isEmpty()) return "";
        if (value.startsWith("http://") || value.startsWith("https://")) return value;
        try {
            return new java.net.URL(new java.net.URL(base), value).toString();
        } catch (Exception e) {
            return value;
        }
    }

    private JSONObject selectEntry(JSONArray plugins, String id, String version, String abi) throws IOException {
        boolean foundId = false;
        StringBuilder availableAbis = new StringBuilder();
        for (int i = 0; i < plugins.length(); i++) {
            JSONObject entry = plugins.optJSONObject(i);
            if (entry == null || !id.equals(entry.optString("id"))) continue;
            foundId = true;
            String entryAbi = entry.optString("abi", "");
            String entryVersion = entry.optString("version", "");
            if (version != null && !version.isEmpty() && !version.equals(entryVersion)) continue;
            if (!abi.equals(entryAbi)) {
                if (availableAbis.indexOf(entryAbi) < 0) {
                    if (availableAbis.length() > 0) availableAbis.append("、");
                    availableAbis.append(entryAbi);
                }
                continue;
            }
            return entry;
        }
        if (!foundId) throw new IOException("插件索引中没有该插件");
        if (version != null && !version.isEmpty()) {
            throw new IOException("没有找到指定版本的插件包");
        }
        throw new IOException("没有适配当前设备架构的插件包（当前 " + abi + "，可用 " + availableAbis + "）");
    }

    // ----------------------------------------------------------- extraction

    private static final class ExtractedPackage {
        JSONObject manifest;
        String pluginJson;
        File rootfsDir;
    }

    private ExtractedPackage extractPackage(File archive, File staging, JSONObject manifest, String pluginId) throws Exception {
        File zipDir = new File(staging, "zip");
        if (!zipDir.mkdirs() && !zipDir.isDirectory()) throw new IOException("无法创建临时目录");
        File tarFile = new File(staging, "rootfs.tar.gz");
        File rootfsDir = new File(staging, "rootfs");
        String pluginJson = null;
        byte[] buffer = new byte[64 * 1024];
        try (ZipInputStream zip = new ZipInputStream(new FileInputStream(archive))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                checkCancelled(pluginId);
                String name = entry.getName();
                while (name.startsWith("./")) name = name.substring(2);
                if (name.startsWith("/") || name.contains("../") || name.equals("..")) {
                    throw new IOException("插件包包含非法路径");
                }
                if (entry.isDirectory()) continue;
                if (name.equals("plugin.json")) {
                    byte[] data = readLimited(zip, MAX_PLUGIN_JSON_BYTES);
                    pluginJson = new String(data, StandardCharsets.UTF_8);
                } else if (name.equals("rootfs.tar.gz")) {
                    try (OutputStream out = new FileOutputStream(tarFile)) {
                        int n;
                        while ((n = zip.read(buffer)) > 0) {
                            checkCancelled(pluginId);
                            out.write(buffer, 0, n);
                        }
                    }
                } else {
                    throw new IOException("插件包包含未知文件：" + name);
                }
            }
        }
        if (pluginJson == null || !tarFile.isFile()) {
            throw new IOException("插件包内容不完整");
        }
        JSONObject pluginMeta = new JSONObject(pluginJson);
        if (!manifest.optString("id").equals(pluginMeta.optString("id"))
            || !manifest.optString("version").equals(pluginMeta.optString("version"))
            || !manifest.optString("abi").equals(pluginMeta.optString("abi"))) {
            throw new IOException("插件包内容与索引不一致");
        }
        emitProgress(pluginId, "extracting", 0, 0);
        LumeTarGz.extract(tarFile, rootfsDir, (count, bytes) -> {
            checkCancelled(pluginId);
            if (count % 150 == 0) {
                try {
                    JSONObject data = new JSONObject();
                    data.put("pluginId", pluginId);
                    data.put("phase", "extracting");
                    data.put("entries", count);
                    data.put("extractedBytes", bytes);
                    emitProgress(data);
                } catch (JSONException ignored) {
                }
            }
        });
        tarFile.delete();
        if (!rootfsDir.isDirectory()) throw new IOException("rootfs 解压失败");
        File[] children = rootfsDir.listFiles();
        if (children == null || children.length == 0) throw new IOException("rootfs 内容为空");
        ExtractedPackage result = new ExtractedPackage();
        result.manifest = pluginMeta;
        result.pluginJson = pluginJson;
        result.rootfsDir = rootfsDir;
        return result;
    }

    private JSObject installEntry(JSONObject entry, String indexUrl, String token, PluginCall call) throws Exception {
        String id = safePluginId(entry.optString("id", ""));
        String version = entry.optString("version", "");
        String abi = entry.optString("abi", "");
        if (version.isEmpty()) throw new IOException("插件版本无效");
        String minApp = entry.optString("minAppVersion", "");
        if (!minApp.isEmpty() && compareVersions(APP_VERSION, minApp) < 0) {
            throw new IOException("需要先更新 Lume 应用（要求 " + minApp + " 及以上）");
        }
        boolean isRuntime = RUNTIME_PLUGIN_ID.equals(id);
        if (entry.optString("type", "").isEmpty()) throw new IOException("插件清单缺少类型");

        long size = entry.optLong("size", 0);
        long installedSize = entry.optLong("installedSize", 0);
        if (size <= 0) throw new IOException("插件包大小无效");
        if (size > MAX_PACKAGE_BYTES) throw new IOException("插件包过大，超过 600 MB 限制");
        if (installedSize > MAX_INSTALLED_BYTES) throw new IOException("插件安装大小超过限制");

        JSONObject state = loadState();
        JSONArray dependencies = entry.optJSONArray("dependencies");
        if (dependencies != null) {
            for (int i = 0; i < dependencies.length(); i++) {
                String dep = dependencies.optString(i, "");
                if (dep.isEmpty() || dep.equals(id)) continue;
                String depId = dependencyId(dep);
                String minVersion = dependencyMinVersion(dep);
                if (depId.isEmpty() || depId.equals(id)) continue;
                JSONObject depEntry = findEntry(state, depId);
                if (depEntry == null) {
                    throw new IOException("需要先安装依赖插件「" + depId + "」");
                }
                if (!depEntry.optBoolean("enabled", true)) {
                    throw new IOException("需要先启用依赖插件「" + depId + "」");
                }
                if (!minVersion.isEmpty()) {
                    JSONObject depManifest = depEntry.optJSONObject("manifest");
                    String installedVersion = depManifest != null ? depManifest.optString("version", "") : "";
                    if (compareVersions(installedVersion, minVersion) < 0) {
                        throw new IOException("需要先更新依赖插件「" + depId + "」（要求 " + minVersion + " 及以上）");
                    }
                }
            }
        }
        JSONObject existingEntry = findEntry(state, id);
        File idDir = pluginDir(id);
        File current = new File(idDir, "current");
        File previous = new File(idDir, "previous");
        long oldSize = current.isDirectory() ? dirSize(current) : 0;
        long oldInstalled = installedSize;
        if (existingEntry != null) {
            JSONObject oldManifest = existingEntry.optJSONObject("manifest");
            if (oldManifest != null) oldInstalled = oldManifest.optLong("installedSize", installedSize);
        }

        StatFs stat = new StatFs(pluginsRoot().getAbsolutePath());
        long free = stat.getAvailableBytes();
        // During update the old version stays until the swap, so both sizes must fit.
        long need = size + installedSize + oldSize + MIN_FREE_BYTES;
        if (free < need) {
            throw new IOException("存储空间不足（需要约 " + ((need + 1024 * 1024 - 1) / (1024 * 1024)) + " MB）");
        }

        String digestHex = entry.optString("sha256", "");
        byte[] expectedDigest = hexToBytes(digestHex);
        if (expectedDigest == null) throw new IOException("插件摘要无效");
        String expectedSignature = entry.optString("signature", "");
        if (expectedSignature.trim().isEmpty()) throw new IOException("插件缺少签名");

        List<String> urls = new ArrayList<>();
        String downloadUrl = resolveUrl(indexUrl, entry.optString("downloadUrl", ""));
        if (!downloadUrl.isEmpty()) urls.add(downloadUrl);
        JSONArray mirrors = entry.optJSONArray("mirrors");
        if (mirrors != null) {
            for (int i = 0; i < mirrors.length(); i++) {
                String mirror = resolveUrl(indexUrl, mirrors.optString(i, ""));
                if (!mirror.isEmpty() && !urls.contains(mirror)) urls.add(mirror);
            }
        }
        if (urls.isEmpty()) throw new IOException("插件缺少下载地址");

        cancelled.remove(id);
        installing.add(id);
        startTaskNotification("正在安装插件", entry.optString("name", id) + " · 下载中");
        File part = new File(downloadsDir(), safeFileName(id) + "-" + safeFileName(version) + "-" + safeFileName(abi) + ".part");
        File staging = new File(idDir, ".staging-" + UUID.randomUUID());
        try {
            deleteRecursive(staging);
            if (!staging.mkdirs()) throw new IOException("无法创建安装临时目录");

            IOException lastError = null;
            boolean verified = false;
            for (String url : urls) {
                checkCancelled(id);
                boolean downloaded = false;
                IOException lastIo = null;
                for (int attempt = 0; attempt < 3 && !downloaded; attempt++) {
                    checkCancelled(id);
                    try {
                        downloadTo(url, part, size, token, id);
                        downloaded = true;
                    } catch (CancelledException ce) {
                        throw ce;
                    } catch (IOException ioe) {
                        lastIo = ioe;
                    }
                }
                if (!downloaded) {
                    lastError = lastIo;
                    continue;
                }
                emitProgress(id, "verifying", size, size);
                if (!verifyPackage(part, expectedDigest, expectedSignature)) {
                    part.delete();
                    lastError = new IOException("插件包校验失败（哈希或签名不匹配）");
                    continue;
                }
                verified = true;
                break;
            }
            if (!verified) {
                throw lastError != null ? lastError : new IOException("插件下载失败");
            }

            startTaskNotification("正在安装插件", entry.optString("name", id) + " · 解压中");
            emitProgress(id, "extracting", 0, 0);
            ExtractedPackage extracted = extractPackage(part, staging, entry, id);
            if (OFFICE_PLUGIN_ID.equals(id)) {
                JSONObject runtimeEntry = findEntry(loadState(), RUNTIME_PLUGIN_ID);
                if (runtimeEntry == null) throw new IOException("需要先安装虚拟运行环境");
                File baseRootfs = new File(pluginDir(RUNTIME_PLUGIN_ID), "current");
                if (!baseRootfs.isDirectory()) throw new IOException("虚拟运行环境文件不完整，请重新安装");
                startTaskNotification("正在安装插件", entry.optString("name", id) + " · 合并运行环境");
                emitProgress(id, "extracting", 0, 0);
                mergeRuntimeBase(extracted.rootfsDir, baseRootfs, id);
            }

            synchronized (STATE_LOCK) {
                JSONObject freshState = loadState();
                JSONObject oldEntry = findEntry(freshState, id);
                String nowManifest = extracted.pluginJson;
                JSONObject newEntry = new JSONObject();
                newEntry.put("manifest", new JSONObject(nowManifest));
                newEntry.put("installedAt", System.currentTimeMillis());
                newEntry.put("sizeOnDisk", dirSize(extracted.rootfsDir));
                newEntry.put("enabled", oldEntry != null ? oldEntry.optBoolean("enabled", true) : true);
                if (oldEntry != null) {
                    JSONObject oldCurrent = new JSONObject();
                    JSONObject oldManifest = oldEntry.optJSONObject("manifest");
                    if (oldManifest != null) oldCurrent.put("manifest", oldManifest);
                    oldCurrent.put("installedAt", oldEntry.optLong("installedAt", 0));
                    oldCurrent.put("sizeOnDisk", oldEntry.optLong("sizeOnDisk", 0));
                    newEntry.put("previous", oldCurrent);
                }

                boolean hadCurrent = current.isDirectory();
                boolean movedOld = false;
                boolean movedNew = false;
                try {
                    if (hadCurrent) {
                        deleteRecursive(previous);
                        if (!current.renameTo(previous)) {
                            throw new IOException("无法保留旧版本");
                        }
                        movedOld = true;
                    }
                    if (!extracted.rootfsDir.renameTo(current)) {
                        throw new IOException("无法安装新版本");
                    }
                    movedNew = true;
                    putEntry(freshState, id, newEntry);
                    saveState(freshState);
                } catch (Exception swapError) {
                    if (movedNew) deleteRecursive(current);
                    if (movedOld) {
                        try {
                            if (previous.renameTo(current)) movedOld = false;
                        } catch (Exception ignored) {
                        }
                    }
                    throw swapError;
                }
            }
            part.delete();
            try {
                JSONObject data = new JSONObject();
                data.put("pluginId", id);
                data.put("phase", "done");
                emitProgress(data);
            } catch (JSONException ignored) {
            }
            JSONObject fresh = loadState();
            JSONObject installed = findEntry(fresh, id);
            return installed != null ? installedInfo(installed) : installedInfo(entry);
        } catch (CancelledException ce) {
            deleteRecursive(staging);
            // Keep the partial package for resuming a later install attempt.
            throw ce;
        } catch (Exception e) {
            deleteRecursive(staging);
            throw e;
        } finally {
            installing.remove(id);
            stopTaskNotification();
            if (isRuntime) {
                // Nothing extra: runtime rootfs is extracted now; the probe is a separate call.
            }
        }
    }

    @PluginMethod
    public void installPlugin(PluginCall call) {
        String id;
        try {
            id = safePluginId(call.getString("id", ""));
        } catch (Exception e) {
            call.reject(messageOf(e));
            return;
        }
        String indexUrl = call.getString("indexUrl", "");
        String token = call.getString("token", "");
        String version = call.getString("version", "");
        call.setKeepAlive(true);
        executor.execute(() -> {
            try {
                JSONArray plugins = verifiedPlugins;
                if (plugins == null || (!indexUrl.isEmpty() && !indexUrl.equals(verifiedIndexUrl))) {
                    fetchIndexInternal(indexUrl, token);
                    plugins = verifiedPlugins;
                }
                if (plugins == null) throw new IOException("尚未加载插件索引");
                JSONObject entry = selectEntry(plugins, id, version, deviceAbi());
                JSObject info = installEntry(entry, indexUrl, token, call);
                JSObject result = new JSObject();
                result.put("installed", info);
                call.resolve(result);
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
            try {
                call.setKeepAlive(false);
            } catch (Exception ignored) {
            }
        });
    }

    @PluginMethod
    public void installLocalPlugin(PluginCall call) {
        String data = call.getString("dataBase64", "");
        if (data == null || data.trim().isEmpty()) {
            call.reject("请选择插件安装包（.zip）。");
            return;
        }
        String encoded = data.trim();
        int comma = encoded.indexOf(',');
        if (encoded.startsWith("data:") && comma > 0) encoded = encoded.substring(comma + 1);
        final byte[] bytes;
        try {
            bytes = Base64.decode(encoded, Base64.DEFAULT);
        } catch (Exception error) {
            call.reject("插件包数据无法解码。");
            return;
        }
        if (bytes == null || bytes.length == 0) {
            call.reject("插件包为空。");
            return;
        }
        if (bytes.length > MAX_PACKAGE_BYTES) {
            call.reject("插件包过大，超过 600 MB 限制");
            return;
        }
        final String localSha256;
        try {
            localSha256 = sha256Hex(bytes);
        } catch (Exception error) {
            call.reject("无法计算插件包摘要。");
            return;
        }
        call.setKeepAlive(true);
        executor.execute(() -> {
            File temp = null;
            try {
                downloadsDir().mkdirs();
                temp = new File(downloadsDir(), "local-" + UUID.randomUUID() + ".zip");
                try (FileOutputStream out = new FileOutputStream(temp)) {
                    out.write(bytes);
                }
                performLocalInstall(call, temp, localSha256);
            } catch (Exception error) {
                call.reject(messageOf(error));
            } finally {
                if (temp != null) temp.delete();
                try {
                    call.setKeepAlive(false);
                } catch (Exception ignored) {
                }
            }
        });
    }

    @PluginMethod
    public void pickLocalPlugin(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] {
                    "application/zip",
                    "application/x-zip-compressed",
                    "application/x-zip",
                    "application/octet-stream",
                }
            );
            startActivityForResult(call, intent, "pickLocalPluginResult");
        } catch (Exception error) {
            call.reject("无法打开文件选择器：" + messageOf(error));
        }
    }

    @ActivityCallback
    private void pickLocalPluginResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            call.reject("已取消选择插件包");
            return;
        }
        Intent data = result.getData();
        final Uri uri = data != null ? data.getData() : null;
        if (uri == null) {
            call.reject("未选择插件包文件");
            return;
        }
        String pickedName = "本地插件包";
        try (
            Cursor cursor = getContext()
                .getContentResolver()
                .query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)
        ) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    String value = cursor.getString(index);
                    if (value != null && !value.isEmpty()) pickedName = value;
                }
            }
        } catch (Exception ignored) {
        }
        final String fileName = pickedName;
        call.setKeepAlive(true);
        executor.execute(() -> {
            File temp = null;
            try {
                if (!fileName.toLowerCase(Locale.ROOT).endsWith(".zip")) {
                    throw new IOException("请选择 .zip 格式的本地插件包。");
                }
                downloadsDir().mkdirs();
                temp = new File(downloadsDir(), "local-" + UUID.randomUUID() + ".zip");
                long total = 0;
                byte[] buffer = new byte[128 * 1024];
                try (
                    InputStream in = getContext().getContentResolver().openInputStream(uri);
                    OutputStream out = new FileOutputStream(temp)
                ) {
                    if (in == null) throw new IOException("无法读取所选插件包。");
                    int read;
                    while ((read = in.read(buffer)) > 0) {
                        total += read;
                        if (total > MAX_PACKAGE_BYTES) throw new IOException("插件包过大，超过 600 MB 限制");
                        out.write(buffer, 0, read);
                    }
                }
                if (total == 0) throw new IOException("插件包为空。");
                performLocalInstall(call, temp, toHex(sha256(temp)));
            } catch (Exception error) {
                call.reject(messageOf(error));
            } finally {
                if (temp != null) temp.delete();
                try {
                    call.setKeepAlive(false);
                } catch (Exception ignored) {
                }
            }
        });
    }

    private void performLocalInstall(PluginCall call, File temp, String localSha256) {
            File staging = null;
            String id = null;
            try {
                JSONObject manifest = null;
                try (ZipInputStream zip = new ZipInputStream(new FileInputStream(temp))) {
                    ZipEntry entry;
                    while ((entry = zip.getNextEntry()) != null) {
                        String name = entry.getName();
                        while (name.startsWith("./")) name = name.substring(2);
                        if (!entry.isDirectory() && name.equals("plugin.json")) {
                            manifest = new JSONObject(new String(readLimited(zip, MAX_PLUGIN_JSON_BYTES), StandardCharsets.UTF_8));
                            break;
                        }
                    }
                }
                if (manifest == null) throw new IOException("插件包缺少 plugin.json");
                id = safePluginId(manifest.optString("id", ""));
                String version = manifest.optString("version", "");
                String abi = manifest.optString("abi", "");
                if (version.isEmpty()) throw new IOException("插件版本无效");
                if (manifest.optString("type", "").isEmpty()) throw new IOException("插件清单缺少类型");
                if (!abi.isEmpty() && !abi.equals(deviceAbi())) {
                    throw new IOException("插件不适用于当前设备架构（" + abi + "）");
                }
                String minApp = manifest.optString("minAppVersion", "");
                if (!minApp.isEmpty() && compareVersions(APP_VERSION, minApp) < 0) {
                    throw new IOException("需要先更新 Lume 应用（要求 " + minApp + " 及以上）");
                }
                long installedSize = manifest.optLong("installedSize", 0);
                if (installedSize > MAX_INSTALLED_BYTES) throw new IOException("插件安装大小超过限制");
                JSONObject state = loadState();
                JSONArray dependencies = manifest.optJSONArray("dependencies");
                if (dependencies != null) {
                    for (int i = 0; i < dependencies.length(); i++) {
                        String dep = dependencies.optString(i, "");
                        if (dep.isEmpty() || dep.equals(id)) continue;
                        String depId = dependencyId(dep);
                        String minVersion = dependencyMinVersion(dep);
                        if (depId.isEmpty() || depId.equals(id)) continue;
                        JSONObject depEntry = findEntry(state, depId);
                        if (depEntry == null) throw new IOException("需要先安装依赖插件「" + depId + "」");
                        if (!depEntry.optBoolean("enabled", true)) {
                            throw new IOException("需要先启用依赖插件「" + depId + "」");
                        }
                        if (!minVersion.isEmpty()) {
                            JSONObject depManifest = depEntry.optJSONObject("manifest");
                            String installedVersion = depManifest != null ? depManifest.optString("version", "") : "";
                            if (compareVersions(installedVersion, minVersion) < 0) {
                                throw new IOException("需要先更新依赖插件「" + depId + "」（要求 " + minVersion + " 及以上）");
                            }
                        }
                    }
                }
                File idDir = pluginDir(id);
                File current = new File(idDir, "current");
                File previous = new File(idDir, "previous");
                long oldSize = current.isDirectory() ? dirSize(current) : 0;
                StatFs stat = new StatFs(pluginsRoot().getAbsolutePath());
                long free = stat.getAvailableBytes();
                long need = temp.length() + installedSize + oldSize + MIN_FREE_BYTES;
                if (free < need) {
                    throw new IOException("存储空间不足（需要约 " + ((need + 1024 * 1024 - 1) / (1024 * 1024)) + " MB）");
                }
                installing.add(id);
                cancelled.remove(id);
                staging = new File(idDir, ".staging-" + UUID.randomUUID());
                deleteRecursive(staging);
                if (!staging.mkdirs()) throw new IOException("无法创建安装临时目录");
                startTaskNotification("正在安装本地插件", manifest.optString("name", id) + " · 解压中");
                emitProgress(id, "extracting", 0, 0);
                ExtractedPackage extracted = extractPackage(temp, staging, manifest, id);
                if (OFFICE_PLUGIN_ID.equals(id)) {
                    JSONObject runtimeEntry = findEntry(loadState(), RUNTIME_PLUGIN_ID);
                    if (runtimeEntry == null) throw new IOException("需要先安装虚拟运行环境");
                    File baseRootfs = new File(pluginDir(RUNTIME_PLUGIN_ID), "current");
                    if (!baseRootfs.isDirectory()) throw new IOException("虚拟运行环境文件不完整，请重新安装");
                    startTaskNotification("正在安装本地插件", manifest.optString("name", id) + " · 合并运行环境");
                    mergeRuntimeBase(extracted.rootfsDir, baseRootfs, id);
                }
                synchronized (STATE_LOCK) {
                    JSONObject freshState = loadState();
                    JSONObject oldEntry = findEntry(freshState, id);
                    JSONObject newEntry = new JSONObject();
                    newEntry.put("manifest", new JSONObject(extracted.pluginJson));
                    newEntry.put("installedAt", System.currentTimeMillis());
                    newEntry.put("sizeOnDisk", dirSize(extracted.rootfsDir));
                    newEntry.put("local", true);
                    newEntry.put("localSha256", localSha256);
                    newEntry.put("enabled", oldEntry != null ? oldEntry.optBoolean("enabled", true) : true);
                    if (oldEntry != null) {
                        JSONObject oldCurrent = new JSONObject();
                        JSONObject oldManifest = oldEntry.optJSONObject("manifest");
                        if (oldManifest != null) oldCurrent.put("manifest", oldManifest);
                        oldCurrent.put("installedAt", oldEntry.optLong("installedAt", 0));
                        oldCurrent.put("sizeOnDisk", oldEntry.optLong("sizeOnDisk", 0));
                        newEntry.put("previous", oldCurrent);
                    }
                    boolean hadCurrent = current.isDirectory();
                    boolean movedOld = false;
                    boolean movedNew = false;
                    try {
                        if (hadCurrent) {
                            deleteRecursive(previous);
                            if (!current.renameTo(previous)) throw new IOException("无法保留旧版本");
                            movedOld = true;
                        }
                        if (!extracted.rootfsDir.renameTo(current)) throw new IOException("无法安装新版本");
                        movedNew = true;
                        putEntry(freshState, id, newEntry);
                        saveState(freshState);
                    } catch (Exception swapError) {
                        if (movedNew) deleteRecursive(current);
                        if (movedOld) {
                            try {
                                if (previous.renameTo(current)) movedOld = false;
                            } catch (Exception ignored) {
                            }
                        }
                        throw swapError;
                    }
                }
                JSONObject done = new JSONObject();
                done.put("pluginId", id);
                done.put("phase", "done");
                emitProgress(done);
                JSONObject fresh = loadState();
                JSONObject installed = findEntry(fresh, id);
                JSObject result = new JSObject();
                result.put("installed", installed != null ? installedInfo(installed) : installedInfo(manifest));
                call.resolve(result);
            } catch (CancelledException ce) {
                if (staging != null) deleteRecursive(staging);
                call.reject("安装已取消");
            } catch (Exception error) {
                if (staging != null) deleteRecursive(staging);
                call.reject(messageOf(error));
            } finally {
                if (id != null) installing.remove(id);
                stopTaskNotification();
            }
    }

    @PluginMethod
    public void cancelInstall(PluginCall call) {
        String id = call.getString("id", "");
        if (id != null && !id.isEmpty()) cancelled.add(id);
        Call active = downloadCall;
        if (active != null) active.cancel();
        JSObject out = new JSObject();
        out.put("cancelled", id != null && !id.isEmpty());
        call.resolve(out);
    }

    // ---------------------------------------------------- uninstall / rollback

    @PluginMethod
    public void uninstallPlugin(PluginCall call) {
        executor.execute(() -> {
            try {
                String id = safePluginId(call.getString("id", ""));
                synchronized (STATE_LOCK) {
                    JSONObject state = loadState();
                    JSONObject entry = findEntry(state, id);
                    if (entry == null) throw new IOException("插件未安装");
                    List<String> dependents = new ArrayList<>();
                    JSONArray arr = pluginsOf(state);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject other = arr.optJSONObject(i);
                        if (other == null) continue;
                        JSONObject manifest = other.optJSONObject("manifest");
                        if (manifest == null) continue;
                        if (id.equals(manifest.optString("id"))) continue;
                        JSONArray deps = manifest.optJSONArray("dependencies");
                        if (deps == null) continue;
                        for (int j = 0; j < deps.length(); j++) {
                            if (id.equals(dependencyId(deps.optString(j, "")))) {
                                dependents.add(manifest.optString("name", manifest.optString("id")));
                                break;
                            }
                        }
                    }
                    if (!dependents.isEmpty()) {
                        throw new IOException("存在依赖此插件的插件，请先卸载：" + String.join("、", dependents));
                    }
                    File dir = pluginDir(id);
                    if (!deleteRecursive(dir)) throw new IOException("无法删除插件文件");
                    removeEntry(state, id);
                    saveState(state);
                }
                JSObject out = new JSObject();
                out.put("removed", true);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
        });
    }

    @PluginMethod
    public void rollbackPlugin(PluginCall call) {
        executor.execute(() -> {
            try {
                String id = safePluginId(call.getString("id", ""));
                JSObject info;
                synchronized (STATE_LOCK) {
                    JSONObject state = loadState();
                    JSONObject entry = findEntry(state, id);
                    if (entry == null) throw new IOException("插件未安装");
                    JSONObject previousEntry = entry.optJSONObject("previous");
                    if (previousEntry == null) throw new IOException("没有可回滚的旧版本");
                    JSONObject previousManifest = previousEntry.optJSONObject("manifest");
                    if (previousManifest == null) throw new IOException("回滚信息无效");
                    File dir = pluginDir(id);
                    File current = new File(dir, "current");
                    File previous = new File(dir, "previous");
                    if (!previous.isDirectory()) throw new IOException("旧版本文件不存在");
                    File temp = new File(dir, ".current-" + UUID.randomUUID());
                    if (!current.renameTo(temp)) throw new IOException("无法切换版本");
                    if (!previous.renameTo(current)) {
                        temp.renameTo(current);
                        throw new IOException("无法恢复旧版本");
                    }
                    if (!temp.renameTo(previous)) {
                        // Keep going; the installed version is valid, stale temp can be removed next time.
                        deleteRecursive(temp);
                    }
                    JSONObject newEntry = new JSONObject();
                    newEntry.put("manifest", previousManifest);
                    newEntry.put("installedAt", previousEntry.optLong("installedAt", System.currentTimeMillis()));
                    newEntry.put("sizeOnDisk", dirSize(current));
                    newEntry.put("enabled", entry.optBoolean("enabled", true));
                    JSONObject oldCurrent = new JSONObject();
                    JSONObject oldManifest = entry.optJSONObject("manifest");
                    if (oldManifest != null) oldCurrent.put("manifest", oldManifest);
                    oldCurrent.put("installedAt", entry.optLong("installedAt", 0));
                    oldCurrent.put("sizeOnDisk", entry.optLong("sizeOnDisk", 0));
                    newEntry.put("previous", oldCurrent);
                    putEntry(state, id, newEntry);
                    saveState(state);
                    info = installedInfo(newEntry);
                }
                call.resolve(info);
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
        });
    }

    // -------------------------------------------------------------- runtime

    /**
     * Copies the runtime base rootfs underneath the office overlay. Files
     * shipped by the office package always win; missing base entries are
     * copied with attributes and symlinks preserved.
     */
    private void mergeRuntimeBase(File overlayRoot, File baseRoot, String pluginId) throws IOException {
        File[] children = baseRoot.listFiles();
        if (children == null) return;
        for (File child : children) {
            checkCancelled(pluginId);
            Path source = child.toPath();
            Path target = new File(overlayRoot, child.getName()).toPath();
            if (Files.isSymbolicLink(source)) {
                if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) continue;
                Files.createSymbolicLink(target, Files.readSymbolicLink(source));
            } else if (child.isDirectory()) {
                if (Files.isSymbolicLink(target)) continue;
                if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) {
                    if (!Files.isDirectory(target, LinkOption.NOFOLLOW_LINKS)) continue;
                } else {
                    Files.createDirectories(target);
                }
                mergeRuntimeBase(target.toFile(), child, pluginId);
            } else if (child.isFile()) {
                if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) continue;
                Files.copy(source, target, StandardCopyOption.COPY_ATTRIBUTES);
            }
        }
    }

    private ProcessResult runProot(File rootfs, long timeoutMs) throws IOException {
        return runProot(rootfs, timeoutMs, Collections.emptyList(),
            "uname -a; . /etc/os-release; echo \"$PRETTY_NAME\"; echo lume-runtime-ok",
            Collections.emptyMap());
    }

    private ProcessResult runProot(File rootfs, long timeoutMs, List<String> binds, String script,
                                   Map<String, String> extraEnv) throws IOException {
        File nativeDir = new File(getContext().getApplicationInfo().nativeLibraryDir);
        File proot = new File(nativeDir, RUNTIME_BINARY);
        File loader = new File(nativeDir, RUNTIME_LOADER);
        if (!proot.isFile() || !proot.canExecute()) {
            throw new IOException("运行环境二进制不可执行（请重新安装应用）");
        }
        if (!loader.isFile()) throw new IOException("运行环境加载器缺失（请重新安装应用）");
        File tmpDir = new File(getContext().getCacheDir(), "proot-tmp");
        if (!tmpDir.exists()) tmpDir.mkdirs();
        // Android's app sandbox denies reading /proc/version, which the
        // LibreOffice splash launcher stats before starting. Provide a tiny
        // fake kernel version file and bind it over /proc/version below.
        File procVersion = new File(tmpDir, "proc-version");
        if (!procVersion.isFile()) {
            Files.write(procVersion.toPath(),
                "Linux version 6.6.66-android15-8 (lume@proot) #1 SMP\n".getBytes(StandardCharsets.UTF_8));
        }

        List<String> command = new ArrayList<>();
        command.add(proot.getAbsolutePath());
        command.add("-0");
        command.add("-r");
        command.add(rootfs.getAbsolutePath());
        command.add("-b");
        command.add("/dev");
        command.add("-b");
        command.add("/proc");
        command.add("-b");
        command.add("/sys");
        command.add("-b");
        command.add(procVersion.getAbsolutePath() + ":/proc/version");
        if (binds != null) {
            for (String bind : binds) {
                if (bind == null || bind.isEmpty()) continue;
                command.add("-b");
                command.add(bind);
            }
        }
        command.add("-w");
        command.add("/root");
        command.add("/usr/bin/env");
        command.add("-i");
        command.add("PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
        String home = extraEnv != null && extraEnv.containsKey("HOME") ? extraEnv.get("HOME") : "/root";
        command.add("HOME=" + home);
        command.add("LANG=C.UTF-8");
        if (extraEnv != null) {
            for (Map.Entry<String, String> e : extraEnv.entrySet()) {
                if ("HOME".equals(e.getKey())) continue;
                command.add(e.getKey() + "=" + e.getValue());
            }
        }
        command.add("/bin/bash");
        command.add("-c");
        command.add(script);

        ProcessBuilder builder = new ProcessBuilder(command);
        MapBuilderHelper.applyEnvironment(builder, nativeDir, loader, tmpDir, getContext().getCacheDir());
        builder.redirectErrorStream(true);
        long started = System.currentTimeMillis();
        Process process = builder.start();
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        Thread reader = new Thread(() -> {
            byte[] buf = new byte[4096];
            int total = 0;
            try (InputStream in = process.getInputStream()) {
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (total < 256 * 1024) {
                        output.write(buf, 0, Math.min(n, 256 * 1024 - total));
                        total += n;
                    }
                }
            } catch (IOException ignored) {
            }
        });
        reader.start();
        ProcessResult result = new ProcessResult();
        boolean finished;
        try {
            finished = process.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
            throw new IOException("运行环境测试被中断");
        }
        if (!finished) {
            result.timedOut = true;
            process.destroyForcibly();
        }
        try {
            reader.join(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        result.durationMs = System.currentTimeMillis() - started;
        result.exitCode = finished ? process.exitValue() : -1;
        String out = new String(output.toByteArray(), StandardCharsets.UTF_8);
        if (out.length() > 8000) out = out.substring(0, 8000);
        result.output = out;
        return result;
    }

    private JSObject probeRuntimeInternal() throws Exception {
        JSONObject entry;
        synchronized (STATE_LOCK) {
            entry = findEntry(loadState(), RUNTIME_PLUGIN_ID);
        }
        if (entry == null) throw new IOException("虚拟运行环境尚未安装");
        if (!entry.optBoolean("enabled", true)) {
            throw new IOException("虚拟运行环境已停用，请先在「插件」页启用");
        }
        // The active rootfs contents are mounted at current/ directly.
        File rootfs = new File(pluginDir(RUNTIME_PLUGIN_ID), "current");
        if (!rootfs.isDirectory()) throw new IOException("虚拟运行环境文件不完整，请重新安装");
        ProcessResult result = runProot(rootfs, 30000);
        if (result.timedOut) throw new IOException("运行环境测试超时");
        String output = result.output == null ? "" : result.output;
        int memoryKb = 0;
        Matcher matcher = Pattern.compile("VmHWM:\\s*(\\d+)\\s*kB").matcher(output);
        if (matcher.find()) {
            try {
                memoryKb = Integer.parseInt(matcher.group(1));
            } catch (NumberFormatException ignored) {
            }
        }
        JSObject out = new JSObject();
        out.put("ok", result.exitCode == 0 && output.contains("lume-runtime-ok"));
        out.put("exitCode", result.exitCode);
        out.put("durationMs", result.durationMs);
        out.put("output", output);
        out.put("memoryKb", memoryKb);
        out.put("abi", deviceAbi());
        out.put("appVersion", APP_VERSION);
        return out;
    }

    @PluginMethod
    public void probeRuntime(PluginCall call) {
        executor.execute(() -> {
            try {
                call.resolve(probeRuntimeInternal());
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
        });
    }

    private JSONObject requireInstalled(String id, String message) throws Exception {
        JSONObject entry;
        synchronized (STATE_LOCK) {
            entry = findEntry(loadState(), id);
        }
        if (entry == null) throw new IOException(message);
        if (!entry.optBoolean("enabled", true)) {
            String name = RUNTIME_PLUGIN_ID.equals(id)
                ? "虚拟运行环境"
                : OFFICE_PLUGIN_ID.equals(id) ? "办公文件插件" : "插件";
            throw new IOException(name + "已停用，请先在「插件」页启用");
        }
        return entry;
    }

    private void checkOfficeRuntimeRequirement(JSONObject officeManifest) throws Exception {
        JSONArray deps = officeManifest.optJSONArray("dependencies");
        if (deps == null) return;
        for (int i = 0; i < deps.length(); i++) {
            String spec = deps.optString(i, "");
            if (!RUNTIME_PLUGIN_ID.equals(dependencyId(spec))) continue;
            String minVersion = dependencyMinVersion(spec);
            if (minVersion.isEmpty()) return;
            JSONObject runtimeEntry = findEntry(loadState(), RUNTIME_PLUGIN_ID);
            JSONObject runtimeManifest = runtimeEntry != null ? runtimeEntry.optJSONObject("manifest") : null;
            String runtimeVersion = runtimeManifest != null ? runtimeManifest.optString("version", "") : "";
            if (compareVersions(runtimeVersion, minVersion) < 0) {
                throw new IOException("虚拟运行环境版本过低（需要 " + minVersion + " 及以上），请先更新");
            }
            return;
        }
    }

    private File requireOfficeRootfs() throws Exception {
        JSONObject officeEntry = requireInstalled(OFFICE_PLUGIN_ID, "办公文件插件尚未安装");
        JSONObject officeManifest = officeEntry.optJSONObject("manifest");
        if (officeManifest == null) throw new IOException("办公文件插件信息无效");
        requireInstalled(RUNTIME_PLUGIN_ID, "需要先安装虚拟运行环境");
        checkOfficeRuntimeRequirement(officeManifest);
        File rootfs = new File(pluginDir(OFFICE_PLUGIN_ID), "current");
        if (!rootfs.isDirectory()) throw new IOException("办公文件插件文件不完整，请重新安装");
        File runtimeRootfs = new File(pluginDir(RUNTIME_PLUGIN_ID), "current");
        if (!runtimeRootfs.isDirectory()) throw new IOException("虚拟运行环境文件不完整，请重新安装");
        synchronized (officeRootLock) {
            ensureOfficeRuntimeBase(rootfs, runtimeRootfs);
        }
        return rootfs;
    }

    /**
     * Repairs an office rootfs that was installed against an older runtime
     * (or before the runtime base was complete). The office package is only an
     * overlay and relies on the runtime for /usr/bin/env, bash and the loader.
     */
    private void ensureOfficeRuntimeBase(File officeRootfs, File runtimeRootfs) throws IOException {
        // Always merge the runtime base. Checking only a few paths is not
        // enough: proot reports "execve(/usr/bin/env)" when env exists but its
        // dynamic loader or another base file is missing, so a partial merge
        // must be repaired even when the top-level entries are present.
        mergeRuntimeBase(officeRootfs, runtimeRootfs, OFFICE_PLUGIN_ID);
        // Runtime-owned executables and the ELF loader must come from the
        // runtime package. Replace them even when a stale or wrong-architecture
        // copy already exists in the office rootfs.
        List<String> ownedByRuntime = new ArrayList<>(Arrays.asList(
            "usr/bin/env", "usr/bin/bash", "bin", "lib"));
        String abi = deviceAbi();
        if ("arm64".equals(abi)) {
            ownedByRuntime.add("usr/lib/ld-linux-aarch64.so.1");
            ownedByRuntime.add("usr/lib/aarch64-linux-gnu/ld-linux-aarch64.so.1");
            ownedByRuntime.add("usr/lib/aarch64-linux-gnu/libc.so.6");
        } else if ("x86_64".equals(abi)) {
            ownedByRuntime.add("lib64");
            ownedByRuntime.add("usr/lib64/ld-linux-x86-64.so.2");
            ownedByRuntime.add("usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2");
            ownedByRuntime.add("usr/lib/x86_64-linux-gnu/libc.so.6");
        }
        for (String relative : ownedByRuntime) {
            copyRuntimeEntryForce(officeRootfs, runtimeRootfs, relative);
        }
        List<String> missing = missingOfficeRuntimeEntries(officeRootfs);
        if (!missing.isEmpty()) {
            throw new IOException("办公文件插件运行环境不完整（缺少 " + String.join("、", missing)
                + "），请重新安装办公文件插件或虚拟运行环境");
        }
        int expectedMachine = "arm64".equals(abi) ? 183 : ("x86_64".equals(abi) ? 62 : -1);
        if (expectedMachine != -1) {
            File env = new File(officeRootfs, "usr/bin/env");
            String loaderPath = "arm64".equals(abi)
                ? "usr/lib/aarch64-linux-gnu/ld-linux-aarch64.so.1"
                : "usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2";
            File loader = new File(officeRootfs, loaderPath);
            if (elfMachine(env) != expectedMachine || elfMachine(loader) != expectedMachine) {
                throw new IOException("办公文件插件运行环境架构不匹配，请重新安装办公文件插件或虚拟运行环境");
            }
        }
    }

    private void copyRuntimeEntryForce(File overlayRoot, File baseRoot, String relative) throws IOException {
        File source = new File(baseRoot, relative);
        if (!Files.exists(source.toPath(), LinkOption.NOFOLLOW_LINKS)) return;
        File target = new File(overlayRoot, relative);
        Path sourcePath = source.toPath();
        if (Files.isSymbolicLink(sourcePath)) {
            deleteRecursively(target);
            Files.createDirectories(target.getParentFile().toPath());
            Files.createSymbolicLink(target.toPath(), Files.readSymbolicLink(sourcePath));
        } else if (source.isFile()) {
            deleteRecursively(target);
            Files.createDirectories(target.getParentFile().toPath());
            Files.copy(sourcePath, target.toPath(),
                StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES);
        }
    }

    private static void deleteRecursively(File file) throws IOException {
        Path path = file.toPath();
        if (!Files.exists(path, LinkOption.NOFOLLOW_LINKS)) return;
        if (Files.isSymbolicLink(path) || Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) {
            Files.delete(path);
            return;
        }
        if (Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursively(child);
            }
            Files.delete(path);
        }
    }

    private static int elfMachine(File file) {
        if (!file.isFile()) return -1;
        try (InputStream in = new FileInputStream(file)) {
            byte[] head = new byte[20];
            if (in.read(head) < 20) return -1;
            if ((head[0] & 0xFF) != 0x7f || head[1] != 'E' || head[2] != 'L' || head[3] != 'F') return -1;
            return (head[18] & 0xFF) | ((head[19] & 0xFF) << 8);
        } catch (IOException e) {
            return -1;
        }
    }

    private List<String> missingOfficeRuntimeEntries(File officeRootfs) {
        List<String> missing = new ArrayList<>();
        List<String> required = new ArrayList<>(Arrays.asList(
            "usr/bin/env", "usr/bin/bash", "bin", "lib", "usr/bin/python3"));
        String abi = deviceAbi();
        if ("arm64".equals(abi)) {
            required.add("usr/lib/ld-linux-aarch64.so.1");
            required.add("usr/lib/aarch64-linux-gnu/ld-linux-aarch64.so.1");
            required.add("usr/lib/aarch64-linux-gnu/libc.so.6");
        } else if ("x86_64".equals(abi)) {
            required.add("lib64");
            required.add("usr/lib64/ld-linux-x86-64.so.2");
            required.add("usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2");
            required.add("usr/lib/x86_64-linux-gnu/libc.so.6");
        }
        for (String relative : required) {
            // Follow symlinks here: a broken loader/bin symlink still fails
            // execve even though the link itself exists.
            if (!Files.exists(new File(officeRootfs, relative).toPath())) {
                missing.add(relative);
            }
        }
        return missing;
    }

    private static String mimeForOfficeTarget(String target) {
        switch (target) {
            case "pdf":
                return "application/pdf";
            case "docx":
                return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "xlsx":
                return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "pptx":
                return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            case "odt":
                return "application/vnd.oasis.opendocument.text";
            case "ods":
                return "application/vnd.oasis.opendocument.spreadsheet";
            case "odp":
                return "application/vnd.oasis.opendocument.presentation";
            case "rtf":
                return "application/rtf";
            case "txt":
                return "text/plain";
            case "csv":
                return "text/csv";
            case "html":
                return "text/html";
            default:
                return "application/octet-stream";
        }
    }

    private JSObject probeOfficeInternal() throws Exception {
        File rootfs = requireOfficeRootfs();
        String script =
            "/usr/lib/libreoffice/program/soffice --headless --norestore --nolockcheck --nodefault " +
            "--nofirststartwizard -env:UserInstallation=file:///tmp/lo-probe --version 2>&1; echo lume-office-ok";
        Map<String, String> env = Collections.singletonMap("SAL_USE_VCLPLUGIN", "svp");
        synchronized (OFFICE_LOCK) {
            ProcessResult result = runProot(rootfs, 120000, Collections.emptyList(), script, env);
            if (result.timedOut) throw new IOException("办公文件插件测试超时");
            String output = result.output == null ? "" : result.output;
            JSObject out = new JSObject();
            out.put("ok", result.exitCode == 0
                && output.contains("lume-office-ok")
                && Pattern.compile("LibreOffice\\s+\\d").matcher(output).find());
            out.put("exitCode", result.exitCode);
            out.put("durationMs", result.durationMs);
            out.put("output", output.length() > 8000 ? output.substring(0, 8000) : output);
            out.put("abi", deviceAbi());
            return out;
        }
    }

    @PluginMethod
    public void probeOffice(PluginCall call) {
        executor.execute(() -> {
            try {
                call.resolve(probeOfficeInternal());
            } catch (Exception e) {
                call.reject(messageOf(e));
            }
        });
    }

    @PluginMethod
    public void convertWithOffice(PluginCall call) {
        String inputName = call.getString("inputName", "");
        String inputBase64 = call.getString("inputBase64", "");
        String target = call.getString("target", "pdf");
        if (target == null) target = "pdf";
        target = target.trim().toLowerCase(Locale.US);
        if (!OFFICE_TARGETS.contains(target)) {
            call.reject("不支持的输出格式");
            return;
        }
        if (inputBase64 == null || inputBase64.isEmpty()) {
            call.reject("缺少输入文件");
            return;
        }
        String lowerName = inputName == null ? "" : inputName.toLowerCase(Locale.US);
        int dot = lowerName.lastIndexOf('.');
        if (dot < 0 || dot == lowerName.length() - 1) {
            call.reject("无法识别输入文件格式");
            return;
        }
        String inputExt = lowerName.substring(dot + 1);
        if (!OFFICE_INPUT_EXTENSIONS.contains(inputExt)) {
            call.reject("不支持转换此类型的输入文件");
            return;
        }
        if (inputExt.equals(target)) {
            call.reject("输入与输出格式相同");
            return;
        }
        final String sourceExt = inputExt;
        final String outputTarget = target;
        final String displayBase = inputName.substring(0, inputName.lastIndexOf('.'));
        call.setKeepAlive(true);
        executor.execute(() -> {
            File work = new File(getContext().getCacheDir(), "office-" + UUID.randomUUID());
            try {
                byte[] inputBytes;
                try {
                    inputBytes = Base64.decode(inputBase64, Base64.DEFAULT);
                } catch (IllegalArgumentException e) {
                    throw new IOException("输入文件解码失败");
                }
                if (inputBytes.length > 80L * 1024L * 1024L) throw new IOException("输入文件过大");
                if (!work.mkdirs()) throw new IOException("无法创建转换临时目录");
                String inputFileName = "input." + sourceExt;
                File inputFile = new File(work, inputFileName);
                Files.write(inputFile.toPath(), inputBytes);
                File rootfs = requireOfficeRootfs();
                String script =
                    "/usr/lib/libreoffice/program/soffice --headless --norestore --nolockcheck --nodefault " +
                    "--nofirststartwizard -env:UserInstallation=file:///tmp/lo-profile " +
                    "--convert-to " + outputTarget + " --outdir /tmp /tmp/" + inputFileName + " 2>&1";
                Map<String, String> env = Collections.singletonMap("SAL_USE_VCLPLUGIN", "svp");
                JSONObject officeEntry = requireInstalled(OFFICE_PLUGIN_ID, "办公文件插件尚未安装");
                String officeName = officeEntry.optJSONObject("manifest") != null
                    ? officeEntry.optJSONObject("manifest").optString("name", OFFICE_PLUGIN_ID) : OFFICE_PLUGIN_ID;
                startTaskNotification("正在转换文档", officeName + " · " + displayBase + " → " + outputTarget);
                ProcessResult result;
                synchronized (OFFICE_LOCK) {
                    result = runProot(rootfs, 180000,
                        Collections.singletonList(work.getAbsolutePath() + ":/tmp"), script, env);
                }
                if (result.timedOut) throw new IOException("文档转换超时");
                File outputFile = new File(work, "input." + outputTarget);
                if (!outputFile.isFile()) {
                    File[] files = work.listFiles();
                    if (files != null) {
                        for (File f : files) {
                            if (f.isFile() && f.getName().toLowerCase(Locale.US).endsWith("." + outputTarget)) {
                                outputFile = f;
                                break;
                            }
                        }
                    }
                }
                if (result.exitCode != 0 || !outputFile.isFile()) {
                    String out = result.output == null ? "" : result.output;
                    if (out.length() > 1200) out = out.substring(0, 1200);
                    throw new IOException("文档转换失败" + (out.trim().isEmpty() ? "" : "：" + out.trim()));
                }
                if (outputFile.length() > 100L * 1024L * 1024L) throw new IOException("转换结果过大");
                byte[] outBytes = Files.readAllBytes(outputFile.toPath());
                String resultName = (displayBase.trim().isEmpty() ? "converted" : displayBase) + "." + outputTarget;
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("fileName", resultName);
                out.put("mime", mimeForOfficeTarget(outputTarget));
                out.put("base64", Base64.encodeToString(outBytes, Base64.NO_WRAP));
                out.put("exitCode", result.exitCode);
                out.put("durationMs", result.durationMs);
                String log = result.output == null ? "" : result.output;
                out.put("output", log.length() > 2000 ? log.substring(0, 2000) : log);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(messageOf(e));
            } finally {
                deleteRecursive(work);
                stopTaskNotification();
                try {
                    call.setKeepAlive(false);
                } catch (Exception ignored) {
                }
            }
        });
    }

    /**
     * Builds a rich document from a declarative JSON spec with a controlled
     * LibreOffice UNO/Python script bundled in the Office plugin rootfs. No
     * caller-supplied code is ever executed.
     */
    @PluginMethod
    public void composeWithOffice(PluginCall call) {
        String specJson = call.getString("specJson", "");
        String target = call.getString("format", "docx");
        String requestedName = call.getString("fileName", "document");
        if (target == null) target = "docx";
        target = target.trim().toLowerCase(Locale.US);
        if (!OFFICE_TARGETS.contains(target)) {
            call.reject("不支持的输出格式");
            return;
        }
        if (specJson == null || specJson.trim().isEmpty()) {
            call.reject("缺少文档内容");
            return;
        }
        if (specJson.getBytes(StandardCharsets.UTF_8).length > MAX_COMPOSE_SPEC_BYTES) {
            call.reject("文档内容过大（最大 32MB）");
            return;
        }
        final String outputTarget = target;
        final String specBody = specJson;
        String cleanName = requestedName == null ? "document" : requestedName.trim();
        int slash = Math.max(cleanName.lastIndexOf('/'), cleanName.lastIndexOf('\\'));
        if (slash >= 0) cleanName = cleanName.substring(slash + 1);
        if (cleanName.isEmpty()) cleanName = "document";
        if (!cleanName.toLowerCase(Locale.US).endsWith("." + outputTarget)) {
            cleanName = cleanName + "." + outputTarget;
        }
        final String resultName = cleanName;
        final String displayBase = resultName.substring(0, resultName.length() - outputTarget.length() - 1);
        call.setKeepAlive(true);
        executor.execute(() -> {
            File work = new File(getContext().getCacheDir(), "office-compose-" + UUID.randomUUID());
            try {
                if (!work.mkdirs()) throw new IOException("无法创建文档生成临时目录");
                File specFile = new File(work, "spec.json");
                Files.write(specFile.toPath(), specBody.getBytes(StandardCharsets.UTF_8));
                File rootfs = requireOfficeRootfs();
                File scriptFile = new File(rootfs, "usr/share/lume/office/compose.py");
                if (!scriptFile.isFile()) {
                    throw new IOException("办公插件版本过旧，请重新安装新版办公文件插件");
                }
                String script =
                    "/usr/bin/python3 /usr/share/lume/office/compose.py /tmp/spec.json /tmp/output." +
                    outputTarget + " 2>&1";
                Map<String, String> env = new HashMap<>();
                env.put("SAL_USE_VCLPLUGIN", "svp");
                env.put("HOME", "/tmp");
                JSONObject officeEntry = requireInstalled(OFFICE_PLUGIN_ID, "办公文件插件尚未安装");
                String officeName = officeEntry.optJSONObject("manifest") != null
                    ? officeEntry.optJSONObject("manifest").optString("name", OFFICE_PLUGIN_ID) : OFFICE_PLUGIN_ID;
                startTaskNotification("正在生成文档", officeName + " · " + displayBase + " → " + outputTarget);
                ProcessResult result;
                synchronized (OFFICE_LOCK) {
                    result = runProot(rootfs, 300000,
                        Collections.singletonList(work.getAbsolutePath() + ":/tmp"), script, env);
                }
                if (result.timedOut) throw new IOException("文档生成超时（LibreOffice 未能及时完成）");
                File outputFile = new File(work, "output." + outputTarget);
                if (!outputFile.isFile()) {
                    File[] files = work.listFiles();
                    if (files != null) {
                        for (File f : files) {
                            if (f.isFile() && f.getName().toLowerCase(Locale.US).endsWith("." + outputTarget)) {
                                outputFile = f;
                                break;
                            }
                        }
                    }
                }
                if (result.exitCode != 0 || !outputFile.isFile()) {
                    String out = result.output == null ? "" : result.output;
                    if (out.length() > 1800) out = out.substring(out.length() - 1800);
                    throw new IOException("文档生成失败" + (out.trim().isEmpty() ? "" : "：" + out.trim()));
                }
                if (outputFile.length() > 100L * 1024L * 1024L) throw new IOException("生成结果过大");
                byte[] outBytes = Files.readAllBytes(outputFile.toPath());
                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("fileName", resultName);
                out.put("mime", mimeForOfficeTarget(outputTarget));
                out.put("base64", Base64.encodeToString(outBytes, Base64.NO_WRAP));
                out.put("exitCode", result.exitCode);
                out.put("durationMs", result.durationMs);
                String log = result.output == null ? "" : result.output;
                out.put("output", log.length() > 2000 ? log.substring(0, 2000) : log);
                call.resolve(out);
            } catch (Exception e) {
                String raw = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (raw.length() > 1400) raw = raw.substring(raw.length() - 1400);
                call.reject(raw);
            } finally {
                deleteRecursive(work);
                stopTaskNotification();
                try {
                    call.setKeepAlive(false);
                } catch (Exception ignored) {
                }
            }
        });
    }

    // Small indirection so the environment block stays readable above.
    private static final class MapBuilderHelper {
        static void applyEnvironment(ProcessBuilder builder, File nativeDir, File loader, File tmpDir, File cacheDir) {
            Map<String, String> env = builder.environment();
            env.put("LD_LIBRARY_PATH", nativeDir.getAbsolutePath());
            env.put("PROOT_LOADER", loader.getAbsolutePath());
            env.put("PROOT_TMP_DIR", tmpDir.getAbsolutePath());
            env.put("PROOT_NO_SECCOMP", "1");
            env.put("TMPDIR", tmpDir.getAbsolutePath());
        }
    }
}
