package com.lume.chat;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Local media storage for Lume.
 *
 * Generated images and videos are written into the app-private media directory and
 * served to the WebView through Capacitor's local file proxy. Files can also be
 * exported into the system Downloads folder.
 */
@CapacitorPlugin(name = "LumeFiles")
public class LumeFilesPlugin extends Plugin {

    private static final String TAG = "LumeFiles";
    private static final Pattern MEDIA_ID = Pattern.compile(
            "^(img|vid)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|jpeg|webp|gif|mp4|webm)$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTACHMENT_ID = Pattern.compile(
            "^up-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.[a-z0-9]{1,8}$",
            Pattern.CASE_INSENSITIVE);
    private static final long MAX_IMAGE_BYTES = 30L * 1024 * 1024;
    private static final long MAX_VIDEO_BYTES = 250L * 1024 * 1024;
    private static final long MAX_READ_BYTES = 150L * 1024 * 1024;
    private static final long MAX_ATTACHMENT_READ_BYTES = 50L * 1024 * 1024;
    private static final long ATTACHMENT_IMAGE_BYTES = 15L * 1024 * 1024;
    private static final long ATTACHMENT_DOC_BYTES = 50L * 1024 * 1024;
    private static final long ATTACHMENT_AUDIO_VIDEO_BYTES = 100L * 1024 * 1024;
    private static final int MAX_ATTACHMENTS = 8;

    private static final Set<String> IMAGE_EXTS = new HashSet<>(Arrays.asList("png", "jpg", "jpeg", "webp", "gif"));
    private static final Set<String> AUDIO_EXTS = new HashSet<>(Arrays.asList("mp3", "m4a", "wav", "ogg"));
    private static final Set<String> VIDEO_EXTS = new HashSet<>(Arrays.asList("mp4", "webm", "mov"));
    private static final Set<String> DOC_EXTS = new HashSet<>(Arrays.asList(
            "pdf", "docx", "xlsx", "pptx", "txt", "md", "markdown", "csv", "json"));
    private static final Set<String> ALL_ATTACHMENT_EXTS = new HashSet<>();
    static {
        ALL_ATTACHMENT_EXTS.addAll(IMAGE_EXTS);
        ALL_ATTACHMENT_EXTS.addAll(AUDIO_EXTS);
        ALL_ATTACHMENT_EXTS.addAll(VIDEO_EXTS);
        ALL_ATTACHMENT_EXTS.addAll(DOC_EXTS);
    }

    private final Map<String, String> MIME_BY_EXT = new LinkedHashMap<>();
    {
        MIME_BY_EXT.put("png", "image/png");
        MIME_BY_EXT.put("jpg", "image/jpeg");
        MIME_BY_EXT.put("jpeg", "image/jpeg");
        MIME_BY_EXT.put("webp", "image/webp");
        MIME_BY_EXT.put("gif", "image/gif");
        MIME_BY_EXT.put("mp3", "audio/mpeg");
        MIME_BY_EXT.put("m4a", "audio/mp4");
        MIME_BY_EXT.put("wav", "audio/wav");
        MIME_BY_EXT.put("ogg", "audio/ogg");
        MIME_BY_EXT.put("mp4", "video/mp4");
        MIME_BY_EXT.put("webm", "video/webm");
        MIME_BY_EXT.put("mov", "video/quicktime");
        MIME_BY_EXT.put("pdf", "application/pdf");
        MIME_BY_EXT.put("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        MIME_BY_EXT.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        MIME_BY_EXT.put("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
        MIME_BY_EXT.put("txt", "text/plain");
        MIME_BY_EXT.put("md", "text/markdown");
        MIME_BY_EXT.put("markdown", "text/markdown");
        MIME_BY_EXT.put("csv", "text/csv");
        MIME_BY_EXT.put("json", "application/json");
    }

    private ActivityResultLauncher<String[]> pickLauncher;
    private String pendingPickId;

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final OkHttpClient httpClient = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();

    @Override
    public void load() {
        pickLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.OpenMultipleDocuments(),
                uris -> {
                    String callId = pendingPickId;
                    pendingPickId = null;
                    PluginCall call = callId == null ? null : getBridge().getSavedCall(callId);
                    if (call == null) return;
                    handlePickedUris(call, uris);
                });
    }

    private File mediaDir() {
        File dir = new File(getContext().getFilesDir(), "media");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private File attachmentDir() {
        File dir = new File(getContext().getFilesDir(), "attachments");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private File resolveMedia(String id) {
        if (id == null || !MEDIA_ID.matcher(id).matches()) return null;
        try {
            File dir = mediaDir();
            File file = new File(dir, id);
            String dirPath = dir.getCanonicalPath() + File.separator;
            if (!file.getCanonicalPath().startsWith(dirPath)) return null;
            return file;
        } catch (IOException e) {
            return null;
        }
    }

    private File resolveAttachment(String id) {
        if (id == null || !ATTACHMENT_ID.matcher(id).matches()) return null;
        try {
            File dir = attachmentDir();
            File file = new File(dir, id);
            String dirPath = dir.getCanonicalPath() + File.separator;
            if (!file.getCanonicalPath().startsWith(dirPath)) return null;
            return file;
        } catch (IOException e) {
            return null;
        }
    }

    private static String mimeForExtension(String extension) {
        switch (extension.toLowerCase()) {
            case "png":
                return "image/png";
            case "jpg":
            case "jpeg":
                return "image/jpeg";
            case "webp":
                return "image/webp";
            case "gif":
                return "image/gif";
            case "mp4":
                return "video/mp4";
            case "webm":
                return "video/webm";
            case "mov":
                return "video/quicktime";
            case "mp3":
                return "audio/mpeg";
            case "m4a":
                return "audio/mp4";
            case "wav":
                return "audio/wav";
            case "ogg":
                return "audio/ogg";
            case "pdf":
                return "application/pdf";
            case "docx":
                return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "xlsx":
                return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "pptx":
                return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            case "txt":
                return "text/plain";
            case "md":
            case "markdown":
                return "text/markdown";
            case "csv":
                return "text/csv";
            case "json":
                return "application/json";
            default:
                return "application/octet-stream";
        }
    }

    private static long maxBytesForAttachmentExt(String ext) {
        if (IMAGE_EXTS.contains(ext)) return ATTACHMENT_IMAGE_BYTES;
        if (AUDIO_EXTS.contains(ext) || VIDEO_EXTS.contains(ext)) return ATTACHMENT_AUDIO_VIDEO_BYTES;
        return ATTACHMENT_DOC_BYTES;
    }

    private static String extensionFromName(String name) {
        if (name == null) return "";
        String clean = name.trim();
        int slash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
        if (slash >= 0) clean = clean.substring(slash + 1);
        int dot = clean.lastIndexOf('.');
        if (dot < 0 || dot == clean.length() - 1) return "";
        return clean.substring(dot + 1).toLowerCase();
    }

    private static String sanitizeAttachmentName(String name, String fallbackExt) {
        String clean = name == null ? "" : name.trim().replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]", "_");
        if (clean.length() > 200) clean = clean.substring(0, 200);
        if (clean.isEmpty()) clean = "attachment." + fallbackExt;
        return clean;
    }

    private static String extensionFromId(String id) {
        int dot = id.lastIndexOf('.');
        return dot < 0 ? "" : id.substring(dot + 1).toLowerCase();
    }

    private static String sniffImageExtension(byte[] bytes) {
        if (bytes.length >= 8
                && bytes[0] == (byte) 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4e && bytes[3] == 0x47
                && bytes[4] == 0x0d && bytes[5] == 0x0a && bytes[6] == 0x1a && bytes[7] == 0x0a) {
            return "png";
        }
        if (bytes.length >= 3 && bytes[0] == (byte) 0xff && bytes[1] == (byte) 0xd8 && bytes[2] == (byte) 0xff) {
            return "jpg";
        }
        if (bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "webp";
        }
        if (bytes.length >= 6 && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F'
                && bytes[3] == '8' && (bytes[4] == '7' || bytes[4] == '9') && bytes[5] == 'a') {
            return "gif";
        }
        return null;
    }

    private static String extensionForMime(String mime) {
        if (mime == null) return "png";
        String value = mime.toLowerCase().split(";")[0].trim();
        if (value.equals("image/png")) return "png";
        if (value.equals("image/jpeg") || value.equals("image/jpg")) return "jpg";
        if (value.equals("image/webp")) return "webp";
        if (value.equals("image/gif")) return "gif";
        if (value.equals("video/mp4")) return "mp4";
        if (value.equals("video/webm")) return "webm";
        return "png";
    }

    private JSObject fileResult(File file, String mime) {
        JSObject ret = new JSObject();
        ret.put("id", file.getName());
        ret.put("path", file.getAbsolutePath());
        ret.put("mime", mime);
        ret.put("bytes", file.length());
        return ret;
    }

    private File writeImageBytes(byte[] bytes, String extension) throws IOException {
        File target = new File(mediaDir(), "img-" + UUID.randomUUID() + "." + extension);
        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(bytes);
        }
        return target;
    }

    @PluginMethod
    public void saveImageBase64(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("Missing image data");
            return;
        }
        executor.execute(() -> {
            try {
                String value = data.trim();
                if (value.startsWith("data:")) {
                    int comma = value.indexOf(',');
                    value = comma < 0 ? "" : value.substring(comma + 1);
                }
                if (value.isEmpty()) {
                    call.reject("empty_image");
                    return;
                }
                byte[] bytes = Base64.decode(value, Base64.DEFAULT);
                if (bytes.length == 0) {
                    call.reject("empty_image");
                    return;
                }
                if (bytes.length > MAX_IMAGE_BYTES) {
                    call.reject("image_too_large");
                    return;
                }
                String extension = sniffImageExtension(bytes);
                if (extension == null) extension = "png";
                File saved = writeImageBytes(bytes, extension);
                call.resolve(fileResult(saved, mimeForExtension(extension)));
            } catch (Exception e) {
                call.reject("save_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void pickFiles(PluginCall call) {
        if (pickLauncher == null) {
            call.reject("无法打开文件选择器");
            return;
        }
        if (pendingPickId != null) {
            call.reject("请先完成当前的文件选择。");
            return;
        }
        int maxCount = MAX_ATTACHMENTS;
        Integer requested = call.getInt("maxCount", MAX_ATTACHMENTS);
        if (requested != null && requested > 0) maxCount = Math.min(requested, MAX_ATTACHMENTS);
        call.setKeepAlive(true);
        pendingPickId = call.getCallbackId();
        try {
            pickLauncher.launch(new String[]{
                    "image/*", "audio/*", "video/*", "application/pdf",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    "text/*", "application/json"
            });
        } catch (Exception e) {
            pendingPickId = null;
            call.reject("无法打开文件选择器：" + e.getMessage());
        }
    }

    private void handlePickedUris(PluginCall call, List<Uri> uris) {
        final int maxCount = Math.max(1, Math.min(call.getInt("maxCount", MAX_ATTACHMENTS), MAX_ATTACHMENTS));
        final ContentResolver resolver = getContext().getContentResolver();
        final List<Uri> selected = uris == null ? new ArrayList<>() : new ArrayList<>(uris);
        executor.execute(() -> {
            try {
                JSONArray files = new JSONArray();
                List<String> errors = new ArrayList<>();
                int copied = 0;
                for (Uri uri : selected) {
                    if (copied >= maxCount) {
                        errors.add("最多添加 " + maxCount + " 个附件，其余文件已忽略。");
                        break;
                    }
                    String displayName = null;
                    long declaredSize = -1;
                    try (Cursor cursor = resolver.query(uri, null, null, null, null)) {
                        if (cursor != null && cursor.moveToFirst()) {
                            int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                            int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                            if (nameIdx >= 0) displayName = cursor.getString(nameIdx);
                            if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) declaredSize = cursor.getLong(sizeIdx);
                        }
                    } catch (Exception ignored) {
                        // Fall through to fallback naming below.
                    }
                    String ext = extensionFromName(displayName);
                    if (ext.isEmpty()) {
                        String mime = resolver.getType(uri);
                        if (mime != null) {
                            for (Map.Entry<String, String> entry : MIME_BY_EXT.entrySet()) {
                                if (entry.getValue().equalsIgnoreCase(mime.split(";")[0].trim())) {
                                    ext = entry.getKey();
                                    break;
                                }
                            }
                        }
                    }
                    if (!ALL_ATTACHMENT_EXTS.contains(ext)) {
                        errors.add("不支持的文件类型：" + (displayName == null ? "未命名文件" : displayName));
                        continue;
                    }
                    long limit = maxBytesForAttachmentExt(ext);
                    if (declaredSize > limit) {
                        errors.add("文件过大：" + displayName + "（上限 " + (limit / (1024 * 1024)) + " MB）");
                        continue;
                    }
                    String extForFile = ext.equals("markdown") ? "md" : ext.equals("jpeg") ? "jpg" : ext;
                    String id = "up-" + UUID.randomUUID() + "." + extForFile;
                    File target = new File(attachmentDir(), id);
                    long total = 0;
                    boolean ok = false;
                    try (InputStream in = resolver.openInputStream(uri);
                         OutputStream out = new FileOutputStream(target)) {
                        if (in == null) throw new IOException("无法读取所选文件");
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            total += read;
                            if (total > limit) {
                                errors.add("文件过大：" + displayName + "（上限 " + (limit / (1024 * 1024)) + " MB）");
                                break;
                            }
                            out.write(buffer, 0, read);
                        }
                        ok = total <= limit;
                    } catch (Exception e) {
                        errors.add("读取失败：" + (displayName == null ? "文件" : displayName) + "（" + e.getMessage() + "）");
                    }
                    if (!ok) {
                        //noinspection ResultOfMethodCallIgnored
                        target.delete();
                        continue;
                    }
                    String cleanName = sanitizeAttachmentName(displayName, extForFile);
                    JSONObject item = new JSONObject();
                    item.put("id", id);
                    item.put("name", cleanName);
                    item.put("mime", mimeForExtension(extForFile));
                    item.put("bytes", total);
                    item.put("path", target.getAbsolutePath());
                    files.put(item);
                    copied++;
                }
                JSObject ret = new JSObject();
                ret.put("files", files);
                ret.put("selected", selected.size());
                ret.put("errors", new JSONArray(errors));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("pick_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void readAttachmentBase64(PluginCall call) {
        String id = call.getString("id");
        File file = resolveAttachment(id);
        executor.execute(() -> {
            try {
                if (file == null || !file.isFile()) {
                    call.reject("not_found");
                    return;
                }
                if (file.length() > MAX_ATTACHMENT_READ_BYTES) {
                    call.reject("file_too_large");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("base64", readFileBase64(file));
                ret.put("mime", mimeForExtension(extensionFromId(file.getName())));
                ret.put("bytes", file.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("read_failed: " + e.getMessage());
            }
        });
    }

    private static String readFileBase64(File file) throws IOException {
        byte[] bytes = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) break;
                offset += read;
            }
        }
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    @PluginMethod
    public void extractVideoFrames(PluginCall call) {
        String id = call.getString("id");
        File file = resolveAttachment(id);
        int maxFrames = 4;
        Integer requested = call.getInt("maxFrames", 4);
        if (requested != null && requested > 0) maxFrames = Math.min(requested, 8);
        final int frameLimit = maxFrames;
        executor.execute(() -> {
            MediaMetadataRetriever retriever = new MediaMetadataRetriever();
            try {
                if (file == null || !file.isFile()) {
                    call.reject("not_found");
                    return;
                }
                String ext = extensionFromId(file.getName());
                if (!VIDEO_EXTS.contains(ext)) {
                    call.reject("not_video");
                    return;
                }
                retriever.setDataSource(file.getAbsolutePath());
                long durationMs = 0;
                String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (duration != null) {
                    try {
                        durationMs = Long.parseLong(duration);
                    } catch (NumberFormatException ignored) {
                        // Duration is optional.
                    }
                }
                LinkedHashSet<Long> positions = new LinkedHashSet<>();
                if (durationMs > 0) {
                    positions.add(0L);
                    positions.add(Math.round(durationMs * 0.33));
                    positions.add(Math.round(durationMs * 0.66));
                    positions.add(Math.max(0L, durationMs - 150));
                } else {
                    positions.add(0L);
                }
                JSONArray frames = new JSONArray();
                int used = 0;
                for (Long ms : positions) {
                    if (used >= frameLimit) break;
                    Bitmap bitmap = null;
                    try {
                        bitmap = retriever.getFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                        if (bitmap == null) {
                            bitmap = retriever.getFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST);
                        }
                        if (bitmap == null) continue;
                        int width = bitmap.getWidth();
                        int height = bitmap.getHeight();
                        if (width > 768 && width > 0) {
                            int scaledHeight = Math.max(1, Math.round(height * 768f / width));
                            Bitmap scaled = Bitmap.createScaledBitmap(bitmap, 768, scaledHeight, true);
                            if (scaled != bitmap) {
                                bitmap.recycle();
                                bitmap = scaled;
                            }
                        }
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        bitmap.compress(Bitmap.CompressFormat.JPEG, 75, out);
                        JSONObject frame = new JSONObject();
                        frame.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                        frame.put("mime", "image/jpeg");
                        frame.put("timestampMs", ms);
                        frames.put(frame);
                        used++;
                    } catch (Exception ignored) {
                        // Skip frames that cannot be decoded.
                    } finally {
                        if (bitmap != null && !bitmap.isRecycled()) bitmap.recycle();
                    }
                }
                JSObject ret = new JSObject();
                ret.put("frames", frames);
                ret.put("durationMs", durationMs > 0 ? durationMs : null);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("frame_extract_failed: " + e.getMessage());
            } finally {
                try {
                    retriever.release();
                } catch (Exception ignored) {
                    // Ignore release failures.
                }
            }
        });
    }

    @PluginMethod
    public void extractAudioWav(PluginCall call) {
        String id = call.getString("id");
        File file = resolveAttachment(id);
        Integer requested = call.getInt("maxSeconds", 300);
        final long maxSeconds = (requested != null && requested > 0) ? Math.min(requested, 300) : 300;
        executor.execute(() -> {
            try {
                if (file == null || !file.isFile()) {
                    call.reject("not_found");
                    return;
                }
                byte[] wav = decodeAudioToWav(file, maxSeconds);
                JSObject ret = new JSObject();
                ret.put("base64", Base64.encodeToString(wav, Base64.NO_WRAP));
                ret.put("mime", "audio/wav");
                ret.put("bytes", wav.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("audio_extract_failed: " + e.getMessage());
            }
        });
    }

    private static void appendMonoPcm(ByteBuffer buffer, int size, int channels, int encoding, ByteArrayOutputStream out) {
        buffer.order(ByteOrder.LITTLE_ENDIAN);
        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
            int frames = size / (4 * channels);
            for (int frame = 0; frame < frames; frame++) {
                float sum = 0f;
                for (int channel = 0; channel < channels; channel++) sum += buffer.getFloat();
                float value = sum / channels;
                int sample = Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(value * 32767f)));
                out.write(sample & 0xff);
                out.write((sample >> 8) & 0xff);
            }
        } else {
            int frames = size / (2 * channels);
            for (int frame = 0; frame < frames; frame++) {
                int sum = 0;
                for (int channel = 0; channel < channels; channel++) sum += buffer.getShort();
                short sample = (short) (sum / channels);
                out.write(sample & 0xff);
                out.write((sample >> 8) & 0xff);
            }
        }
    }

    private static byte[] buildWavFromMonoPcm(byte[] monoRaw, int sourceRate) {
        int sourceSamples = monoRaw.length / 2;
        ShortBuffer input = ByteBuffer.wrap(monoRaw).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
        int targetRate = 16000;
        int outSamples = (int) Math.max(1L, Math.round(sourceSamples * (double) targetRate / Math.max(1, sourceRate)));
        ByteBuffer wav = ByteBuffer.allocate(44 + outSamples * 2).order(ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        wav.putInt(36 + outSamples * 2);
        wav.put("WAVE".getBytes(StandardCharsets.US_ASCII));
        wav.put("fmt ".getBytes(StandardCharsets.US_ASCII));
        wav.putInt(16);
        wav.putShort((short) 1);
        wav.putShort((short) 1);
        wav.putInt(targetRate);
        wav.putInt(targetRate * 2);
        wav.putShort((short) 2);
        wav.putShort((short) 16);
        wav.put("data".getBytes(StandardCharsets.US_ASCII));
        wav.putInt(outSamples * 2);
        for (int i = 0; i < outSamples; i++) {
            double pos = i * (double) sourceRate / targetRate;
            int i0 = (int) pos;
            if (i0 >= sourceSamples) i0 = sourceSamples - 1;
            int i1 = Math.min(sourceSamples - 1, i0 + 1);
            double frac = pos - i0;
            double value = input.get(i0) * (1 - frac) + input.get(i1) * frac;
            short sample = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(value)));
            wav.putShort(sample);
        }
        return wav.array();
    }

    private static byte[] decodeAudioToWav(File input, long maxSeconds) throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(input.getAbsolutePath());
            int trackIndex = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat candidate = extractor.getTrackFormat(i);
                String mime = candidate.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    trackIndex = i;
                    format = candidate;
                    break;
                }
            }
            if (trackIndex < 0 || format == null) throw new IOException("没有可用的音轨。");
            extractor.selectTrack(trackIndex);
            extractor.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
            String mime = format.getString(MediaFormat.KEY_MIME);
            int sampleRate = format.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? format.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 16000;
            int channels = format.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
            int pcmEncoding = AudioFormat.ENCODING_PCM_16BIT;
            long durationUs = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0L;
            long maxUs = maxSeconds * 1_000_000L;
            if (durationUs > 0 && durationUs < maxUs) maxUs = durationUs;
            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(format, null, null, 0);
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            ByteArrayOutputStream mono = new ByteArrayOutputStream();
            boolean inputDone = false;
            boolean outputDone = false;
            int idleTries = 0;
            int inputSamples = 0;
            int outputBuffers = 0;
            while (!outputDone) {
                if (!inputDone) {
                    int inIndex = codec.dequeueInputBuffer(10000);
                    if (inIndex >= 0) {
                        ByteBuffer inBuffer = codec.getInputBuffer(inIndex);
                        if (inBuffer == null) throw new IOException("无法读取音频数据。");
                        int size = extractor.readSampleData(inBuffer, 0);
                        long time = extractor.getSampleTime();
                        if (size < 0 || time < 0 || time > maxUs) {
                            codec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            codec.queueInputBuffer(inIndex, 0, size, time, 0);
                            inputSamples++;
                            extractor.advance();
                        }
                    }
                }
                int outIndex = codec.dequeueOutputBuffer(info, 10000);
                if (outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFormat = codec.getOutputFormat();
                    if (outFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) sampleRate = outFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (outFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = outFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (outFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) pcmEncoding = outFormat.getInteger(MediaFormat.KEY_PCM_ENCODING);
                } else if (outIndex >= 0) {
                    idleTries = 0;
                    ByteBuffer outBuffer = codec.getOutputBuffer(outIndex);
                    if (outBuffer != null && info.size > 0) {
                        outBuffer.position(info.offset);
                        outBuffer.limit(info.offset + info.size);
                        appendMonoPcm(outBuffer, info.size, Math.max(1, channels), pcmEncoding, mono);
                        outputBuffers++;
                    }
                    codec.releaseOutputBuffer(outIndex, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                } else if (outIndex == MediaCodec.INFO_TRY_AGAIN_LATER && inputDone) {
                    idleTries++;
                    if (idleTries > 300) outputDone = true;
                }
            }
            byte[] monoRaw = mono.toByteArray();
            if (monoRaw.length == 0) throw new IOException("没有可用的音频数据。");
            return buildWavFromMonoPcm(monoRaw, Math.max(1, sampleRate));
        } catch (Exception e) {
            if (e instanceof IOException) throw (IOException) e;
            throw new IOException(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        } finally {
            if (codec != null) {
                try {
                    codec.stop();
                } catch (Exception ignored) {
                    // Ignore codec cleanup failures.
                }
                try {
                    codec.release();
                } catch (Exception ignored) {
                    // Ignore codec cleanup failures.
                }
            }
            try {
                extractor.release();
            } catch (Exception ignored) {
                // Ignore extractor cleanup failures.
            }
        }
    }

    @PluginMethod
    public void downloadMedia(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        String kind = "video".equals(call.getString("kind")) ? "video" : "image";
        Long requestedMax = call.getLong("maxBytes", 0L);
        long maxBytes = (requestedMax != null && requestedMax > 0)
                ? requestedMax
                : (kind.equals("video") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES);
        Long requestedTimeout = call.getLong("timeoutMs", 0L);
        long timeoutMs = (requestedTimeout != null && requestedTimeout > 0)
                ? requestedTimeout
                : (kind.equals("video") ? 360000L : 120000L);
        JSObject headers = call.getObject("headers");

        Request.Builder builder = new Request.Builder()
                .url(url)
                .get()
                .header("Accept", kind.equals("video") ? "video/*" : "image/*");
        if (headers != null) {
            Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String key = it.next();
                String value = headers.getString(key);
                if (key == null || value == null || "Range".equalsIgnoreCase(key)) continue;
                builder.header(key, value);
            }
        }
        OkHttpClient client = httpClient.newBuilder()
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build();
        client.newCall(builder.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
            }

            @Override
            public void onResponse(Call c, Response response) {
                try (ResponseBody responseBody = response.body()) {
                    if (!response.isSuccessful() || responseBody == null) {
                        call.reject("HTTP " + response.code());
                        return;
                    }
                    String declared = response.header("Content-Length");
                    if (declared != null) {
                        try {
                            if (Long.parseLong(declared) > maxBytes) {
                                call.reject(kind.equals("video") ? "video_too_large" : "image_too_large");
                                return;
                            }
                        } catch (NumberFormatException ignored) {
                            // Ignore an unparseable Content-Length and enforce while streaming.
                        }
                    }
                    String contentType = response.header("Content-Type");
                    String mime = contentType == null ? "" : contentType.toLowerCase().split(";")[0].trim();
                    if (kind.equals("image")) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        InputStream in = responseBody.byteStream();
                        byte[] buffer = new byte[64 * 1024];
                        long total = 0;
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            total += read;
                            if (total > maxBytes) {
                                call.reject("image_too_large");
                                return;
                            }
                            out.write(buffer, 0, read);
                        }
                        byte[] bytes = out.toByteArray();
                        String extension = sniffImageExtension(bytes);
                        if (extension == null) extension = extensionForMime(mime);
                        File saved = writeImageBytes(bytes, extension);
                        call.resolve(fileResult(saved, mimeForExtension(extension)));
                        return;
                    }

                    String extension = mime.equals("video/webm") ? "webm" : "mp4";
                    File dir = mediaDir();
                    File target = new File(dir, "vid-" + UUID.randomUUID() + "." + extension);
                    File tmp = new File(dir, target.getName() + ".tmp");
                    long total = 0;
                    try (InputStream in = responseBody.byteStream();
                         OutputStream out = new FileOutputStream(tmp)) {
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            total += read;
                            if (total > maxBytes) {
                                //noinspection ResultOfMethodCallIgnored
                                tmp.delete();
                                call.reject("video_too_large");
                                return;
                            }
                            out.write(buffer, 0, read);
                        }
                    }
                    if (!tmp.renameTo(target)) {
                        //noinspection ResultOfMethodCallIgnored
                        tmp.delete();
                        call.reject("save_failed");
                        return;
                    }
                    call.resolve(fileResult(target, mimeForExtension(extension)));
                } catch (IOException e) {
                    call.reject("download_failed: " + e.getMessage());
                }
            }
        });
    }

    @PluginMethod
    public void mediaInfo(PluginCall call) {
        String id = call.getString("id");
        File file = resolveMedia(id);
        JSObject ret = new JSObject();
        if (file == null || !file.isFile()) {
            ret.put("exists", false);
            call.resolve(ret);
            return;
        }
        executor.execute(() -> {
            try {
                JSObject info = new JSObject();
                info.put("exists", true);
                info.put("bytes", file.length());
                String extension = extensionFromId(file.getName());
                String mime = mimeForExtension(extension);
                info.put("mime", mime);
                if (extension.equals("mp4") || extension.equals("webm")) {
                    MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                    try {
                        retriever.setDataSource(file.getAbsolutePath());
                        String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                        if (duration != null) {
                            info.put("durationMs", Long.parseLong(duration));
                        }
                    } catch (Exception ignored) {
                        // Duration is optional; the provider will reject invalid sources.
                    } finally {
                        try {
                            retriever.release();
                        } catch (Exception ignored) {
                            // Ignore release failures.
                        }
                    }
                }
                call.resolve(info);
            } catch (Exception e) {
                call.reject("media_info_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void readMediaBase64(PluginCall call) {
        String id = call.getString("id");
        File file = resolveMedia(id);
        executor.execute(() -> {
            try {
                if (file == null || !file.isFile()) {
                    call.reject("not_found");
                    return;
                }
                if (file.length() > MAX_READ_BYTES) {
                    call.reject("file_too_large");
                    return;
                }
                byte[] bytes = new byte[(int) file.length()];
                try (FileInputStream in = new FileInputStream(file)) {
                    int offset = 0;
                    while (offset < bytes.length) {
                        int read = in.read(bytes, offset, bytes.length - offset);
                        if (read < 0) break;
                        offset += read;
                    }
                }
                JSObject ret = new JSObject();
                ret.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                ret.put("mime", mimeForExtension(extensionFromId(file.getName())));
                ret.put("bytes", bytes.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("read_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String id = call.getString("id");
        File file = resolveMedia(id);
        if (file == null) file = resolveAttachment(id);
        String requestedName = call.getString("displayName");
        if (file == null || !file.isFile()) {
            call.reject("not_found");
            return;
        }
        String extension = extensionFromId(file.getName());
        String mime = mimeForExtension(extension);
        String name = (requestedName == null || requestedName.trim().isEmpty())
                ? "lume-" + file.getName()
                : requestedName.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
        if (!name.contains(".")) name = name + "." + extension;
        final String displayName = name;
        final File source = file;
        executor.execute(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Lume");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        call.reject("save_failed");
                        return;
                    }
                    try (InputStream in = new FileInputStream(source);
                         OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            resolver.delete(uri, null, null);
                            call.reject("save_failed");
                            return;
                        }
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                    } catch (IOException e) {
                        resolver.delete(uri, null, null);
                        call.reject("save_failed: " + e.getMessage());
                        return;
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                    JSObject ret = new JSObject();
                    ret.put("location", "下载/Lume/" + displayName);
                    ret.put("uri", uri.toString());
                    call.resolve(ret);
                    return;
                }

                File dir = new File(
                        getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        "Lume");
                if (!dir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                }
                File target = new File(dir, displayName);
                try (InputStream in = new FileInputStream(source);
                     OutputStream out = new FileOutputStream(target)) {
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                }
                JSObject ret = new JSObject();
                ret.put("location", target.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("save_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveBase64ToDownloads(PluginCall call) {
        String base64 = call.getString("base64");
        String requestedName = call.getString("displayName");
        if (base64 == null || base64.isEmpty()) {
            call.reject("missing_data");
            return;
        }
        final byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("invalid_base64");
            return;
        }
        if (bytes.length == 0) {
            call.reject("missing_data");
            return;
        }
        if (bytes.length > 80L * 1024 * 1024) {
            call.reject("file_too_large");
            return;
        }
        String name = (requestedName == null || requestedName.trim().isEmpty())
                ? "lume-export"
                : requestedName.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
        String extension = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0 && dot < name.length() - 1) extension = name.substring(dot + 1).toLowerCase();
        String requestedMime = call.getString("mime");
        String mime = (requestedMime == null || requestedMime.trim().isEmpty())
                ? mimeForExtension(extension)
                : requestedMime.trim();
        if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
        final String displayName = name;
        final String finalMime = mime;
        executor.execute(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, finalMime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Lume");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        call.reject("save_failed");
                        return;
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            resolver.delete(uri, null, null);
                            call.reject("save_failed");
                            return;
                        }
                        out.write(bytes);
                    } catch (IOException e) {
                        resolver.delete(uri, null, null);
                        call.reject("save_failed: " + e.getMessage());
                        return;
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                    JSObject ret = new JSObject();
                    ret.put("location", "下载/Lume/" + displayName);
                    ret.put("uri", uri.toString());
                    call.resolve(ret);
                    return;
                }

                File dir = new File(
                        getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS),
                        "Lume");
                if (!dir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                }
                File target = new File(dir, displayName);
                try (OutputStream out = new FileOutputStream(target)) {
                    out.write(bytes);
                }
                JSObject ret = new JSObject();
                ret.put("location", target.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("save_failed: " + e.getMessage());
            }
        });
    }
}
