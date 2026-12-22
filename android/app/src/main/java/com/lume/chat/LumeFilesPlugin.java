package com.lume.chat;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.graphics.pdf.PdfRenderer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;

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
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Deque;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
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
            "^(img|vid|gen)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(png|jpg|jpeg|webp|gif|mp4|webm|pdf|docx|xlsx|pptx|csv|json|md|txt)$",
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
    private ActivityResultLauncher<PickVisualMediaRequest> imagePickLauncher;
    private String pendingImagePickId;
    private ActivityResultLauncher<Uri> takePictureLauncher;
    private String pendingPhotoId;
    private File pendingPhotoFile;
    private ActivityResultLauncher<Uri> treeLauncher;
    private String pendingTreePickId;

    private static final long MAX_TEXT_READ_BYTES = 2L * 1024 * 1024;
    private static final long MAX_SAF_WRITE_BYTES = 100L * 1024 * 1024;
    private static final int MAX_PATH_SEGMENTS = 64;

    private static class TreeInfo {
        Uri treeUri;
        String rootId;
        ContentResolver resolver;
    }

    private static class DocRef {
        String id;
        String name;
        String mime;
        long size;
        long modified;
    }

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Map<String, Call> mediaDownloads = new ConcurrentHashMap<>();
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
        imagePickLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.PickMultipleVisualMedia(MAX_ATTACHMENTS),
                uris -> {
                    String callId = pendingImagePickId;
                    pendingImagePickId = null;
                    PluginCall call = callId == null ? null : getBridge().getSavedCall(callId);
                    if (call == null) return;
                    if (uris == null || uris.isEmpty()) {
                        call.reject("已取消选择图片。");
                        return;
                    }
                    handlePickedUris(call, uris);
                });
        takePictureLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.TakePicture(),
                success -> {
                    String callId = pendingPhotoId;
                    pendingPhotoId = null;
                    Uri uri = null;
                    File photo = pendingPhotoFile;
                    pendingPhotoFile = null;
                    PluginCall call = callId == null ? null : getBridge().getSavedCall(callId);
                    if (call == null) return;
                    if (photo != null && success) {
                        uri = FileProvider.getUriForFile(
                                getContext(),
                                getContext().getPackageName() + ".fileprovider",
                                photo);
                    }
                    if (uri == null) {
                        if (photo != null) {
                            //noinspection ResultOfMethodCallIgnored
                            photo.delete();
                        }
                        call.reject("未拍照或已取消。");
                        return;
                    }
                    handlePickedUris(call, Collections.singletonList(uri));
                });
        treeLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.OpenDocumentTree(),
                uri -> {
                    String callId = pendingTreePickId;
                    pendingTreePickId = null;
                    PluginCall call = callId == null ? null : getBridge().getSavedCall(callId);
                    if (call == null || uri == null) return;
                    handlePickedTree(call, uri);
                });
    }

    private File mediaDir() {
        return LumeStoragePaths.directory(getContext().getFilesDir(), "media");
    }

    private File attachmentDir() {
        return LumeStoragePaths.directory(getContext().getFilesDir(), "attachments");
    }

    private File resolveMedia(String id) {
        if (id == null || !MEDIA_ID.matcher(id).matches()) return null;
        return LumeStoragePaths.child(mediaDir(), id);
    }

    private File resolveAttachment(String id) {
        if (id == null || !ATTACHMENT_ID.matcher(id).matches()) return null;
        return LumeStoragePaths.child(attachmentDir(), id);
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

    private static List<String> wrapPdfLines(String text, Paint paint, float maxWidth) {
        List<String> lines = new ArrayList<>();
        String normalized = text == null ? "" : text.replace("\r\n", "\n").replace('\r', '\n');
        for (String rawLine : normalized.split("\n", -1)) {
            if (rawLine.isEmpty()) {
                lines.add("");
                continue;
            }
            String remaining = rawLine;
            while (remaining.length() > 0) {
                int count = paint.breakText(remaining, true, maxWidth, null);
                if (count <= 0) count = 1;
                if (count > 1 && count < remaining.length()
                        && Character.isHighSurrogate(remaining.charAt(count - 1))) {
                    count -= 1;
                }
                lines.add(remaining.substring(0, count));
                remaining = remaining.substring(count);
            }
        }
        return lines;
    }

    @PluginMethod
    public void renderPdfBase64(PluginCall call) {
        final String title = call.getString("title", "");
        final String content = call.getString("content", "");
        Double sizeOption = call.getDouble("fontSize");
        final float bodySize = sizeOption == null ? 11f : Math.max(8f, Math.min(24f, sizeOption.floatValue()));
        final String alignOption = call.getString("align", "left");
        final String titleAlignOption = call.getString("titleAlign", alignOption);
        final Paint.Align bodyAlign = "center".equals(alignOption)
                ? Paint.Align.CENTER
                : "right".equals(alignOption) ? Paint.Align.RIGHT : Paint.Align.LEFT;
        final Paint.Align titleAlign = "center".equals(titleAlignOption)
                ? Paint.Align.CENTER
                : "right".equals(titleAlignOption) ? Paint.Align.RIGHT : Paint.Align.LEFT;
        executor.execute(() -> {
            PdfDocument document = new PdfDocument();
            try {
                final int pageWidth = 595;
                final int pageHeight = 842;
                final float margin = 48f;
                Paint titlePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                titlePaint.setColor(Color.BLACK);
                titlePaint.setTextSize(18f);
                titlePaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
                Paint bodyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                bodyPaint.setColor(Color.BLACK);
                bodyPaint.setTextSize(bodySize);
                bodyPaint.setTextAlign(bodyAlign);
                Paint footerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                footerPaint.setColor(Color.DKGRAY);
                footerPaint.setTextSize(9f);
                footerPaint.setTextAlign(Paint.Align.CENTER);

                List<String> lines = wrapPdfLines(content == null ? "" : content, bodyPaint, pageWidth - margin * 2);
                boolean hasTitle = title != null && !title.trim().isEmpty();
                PdfDocument.Page page = null;
                Canvas canvas = null;
                int pageNumber = 0;
                float y = margin;
                if (hasTitle || lines.isEmpty()) {
                    pageNumber = 1;
                    page = document.startPage(new PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create());
                    canvas = page.getCanvas();
                    if (hasTitle) {
                        titlePaint.setTextAlign(titleAlign);
                        float titleX = titleAlign == Paint.Align.CENTER
                                ? pageWidth / 2f
                                : titleAlign == Paint.Align.RIGHT ? pageWidth - margin : margin;
                        canvas.drawText(title.trim(), titleX, y + 18f, titlePaint);
                        y += 38f;
                    }
                }
                for (String line : lines) {
                    float lineHeight = line.isEmpty() ? 9f : bodySize * 1.55f;
                    if (page == null) {
                        pageNumber += 1;
                        page = document.startPage(new PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create());
                        canvas = page.getCanvas();
                        y = margin;
                    }
                    if (y + lineHeight > pageHeight - margin) {
                        canvas.drawText("第 " + pageNumber + " 页", pageWidth / 2f, pageHeight - 24f, footerPaint);
                        document.finishPage(page);
                        page = null;
                        canvas = null;
                    }
                    if (page == null) {
                        pageNumber += 1;
                        page = document.startPage(new PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create());
                        canvas = page.getCanvas();
                        y = margin;
                    }
                    if (!line.isEmpty()) {
                        float bodyX = bodyAlign == Paint.Align.CENTER
                                ? pageWidth / 2f
                                : bodyAlign == Paint.Align.RIGHT ? pageWidth - margin : margin;
                        canvas.drawText(line, bodyX, y + bodySize, bodyPaint);
                    }
                    y += lineHeight;
                }
                if (page != null) {
                    canvas.drawText("第 " + pageNumber + " 页", pageWidth / 2f, pageHeight - 24f, footerPaint);
                    document.finishPage(page);
                }
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                document.writeTo(output);
                byte[] bytes = output.toByteArray();
                JSObject ret = new JSObject();
                ret.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                ret.put("bytes", bytes.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("pdf_failed: " + e.getMessage());
            } finally {
                document.close();
            }
        });
    }

    @PluginMethod
    public void renderPdfPages(PluginCall call) {
        String data = call.getString("data");
        Integer requestedMax = call.getInt("maxPages", 8);
        int maxPages = Math.max(1, Math.min(20, requestedMax == null ? 8 : requestedMax));
        if (data == null || data.isEmpty()) {
            call.reject("Missing PDF data");
            return;
        }
        executor.execute(() -> {
            File temp = null;
            ParcelFileDescriptor descriptor = null;
            PdfRenderer renderer = null;
            try {
                String value = data.trim();
                if (value.startsWith("data:")) {
                    int comma = value.indexOf(',');
                    value = comma < 0 ? "" : value.substring(comma + 1);
                }
                if (value.isEmpty()) {
                    call.reject("empty_pdf");
                    return;
                }
                byte[] bytes = Base64.decode(value, Base64.DEFAULT);
                if (bytes.length == 0) {
                    call.reject("empty_pdf");
                    return;
                }
                if (bytes.length > MAX_ATTACHMENT_READ_BYTES) {
                    call.reject("pdf_too_large");
                    return;
                }
                temp = File.createTempFile("lume-preview-", ".pdf", getContext().getCacheDir());
                try (FileOutputStream out = new FileOutputStream(temp)) {
                    out.write(bytes);
                }
                descriptor = ParcelFileDescriptor.open(temp, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(descriptor);
                int totalPages = renderer.getPageCount();
                int count = Math.min(totalPages, maxPages);
                JSArray pages = new JSArray();
                for (int index = 0; index < count; index += 1) {
                    PdfRenderer.Page page = renderer.openPage(index);
                    try {
                        int width = 900;
                        int height = Math.max(1, Math.round(width * (page.getHeight() / (float) page.getWidth())));
                        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                        Canvas canvas = new Canvas(bitmap);
                        canvas.drawColor(Color.WHITE);
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        ByteArrayOutputStream output = new ByteArrayOutputStream();
                        bitmap.compress(Bitmap.CompressFormat.JPEG, 82, output);
                        bitmap.recycle();
                        JSObject item = new JSObject();
                        item.put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
                        item.put("width", width);
                        item.put("height", height);
                        pages.put(item);
                    } finally {
                        page.close();
                    }
                }
                JSObject ret = new JSObject();
                ret.put("pages", pages);
                ret.put("totalPages", totalPages);
                ret.put("truncated", totalPages > count);
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject("encrypted_pdf");
            } catch (Exception e) {
                call.reject("pdf_render_failed: " + e.getMessage());
            } finally {
                if (renderer != null) {
                    try {
                        renderer.close();
                    } catch (Exception ignored) {
                    }
                }
                if (descriptor != null) {
                    try {
                        descriptor.close();
                    } catch (Exception ignored) {
                    }
                }
                if (temp != null) {
                    //noinspection ResultOfMethodCallIgnored
                    temp.delete();
                }
            }
        });
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String id = call.getString("id");
        File file = resolveMedia(id);
        if (file == null || !file.isFile()) {
            file = resolveAttachment(id);
        }
        if (file == null || !file.isFile()) {
            call.reject("not_found");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    file);
            String mime = mimeForExtension(extensionFromId(file.getName()));
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType(mime);
            intent.putExtra(Intent.EXTRA_STREAM, uri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, "分享文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("share_failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deleteGeneratedFile(PluginCall call) {
        String id = call.getString("id");
        File file = resolveMedia(id);
        if (file == null || !file.isFile()) {
            file = resolveAttachment(id);
        }
        if (file == null || !file.isFile()) {
            call.reject("not_found");
            return;
        }
        long bytes = file.length();
        boolean deleted = file.delete();
        JSObject ret = new JSObject();
        ret.put("deleted", deleted);
        ret.put("bytes", deleted ? bytes : 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void cleanupMediaFiles(PluginCall call) {
        JSArray keepIds = call.getArray("keepIds");
        Set<String> keep = new HashSet<>();
        if (keepIds != null) {
            for (int index = 0; index < keepIds.length(); index += 1) {
                try {
                    keep.add(keepIds.getString(index));
                } catch (Exception ignored) {
                }
            }
        }
        executor.execute(() -> {
            long freed = 0;
            int deleted = 0;
            File[] files = mediaDir().listFiles();
            if (files != null) {
                for (File file : files) {
                    String name = file.getName();
                    if (!file.isFile() || keep.contains(name) || !MEDIA_ID.matcher(name).matches()) continue;
                    long size = file.length();
                    if (file.delete()) {
                        freed += size;
                        deleted += 1;
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("deleted", deleted);
            ret.put("freedBytes", freed);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void saveGeneratedFileBase64(PluginCall call) {
        String data = call.getString("data");
        String requestedName = call.getString("name", "lume-file");
        String requestedMime = call.getString("mime");
        if (data == null || data.isEmpty()) {
            call.reject("Missing file data");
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
                    call.reject("empty_file");
                    return;
                }
                byte[] bytes = Base64.decode(value, Base64.DEFAULT);
                if (bytes.length == 0) {
                    call.reject("empty_file");
                    return;
                }
                if (bytes.length > MAX_ATTACHMENT_READ_BYTES) {
                    call.reject("file_too_large");
                    return;
                }
                String extension = extensionFromName(requestedName);
                Set<String> allowed = new HashSet<>(Arrays.asList(
                        "png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "pdf",
                        "docx", "xlsx", "pptx", "csv", "json", "md", "txt"));
                if (!allowed.contains(extension)) {
                    String mime = requestedMime == null ? "" : requestedMime.toLowerCase();
                    if (mime.startsWith("image/png")) extension = "png";
                    else if (mime.startsWith("image/jpeg")) extension = "jpg";
                    else if (mime.startsWith("image/webp")) extension = "webp";
                    else if (mime.startsWith("image/gif")) extension = "gif";
                    else if (mime.startsWith("video/mp4")) extension = "mp4";
                    else if (mime.startsWith("video/webm")) extension = "webm";
                    else if (mime.equals("application/pdf")) extension = "pdf";
                    else if (mime.contains("wordprocessingml")) extension = "docx";
                    else if (mime.contains("spreadsheetml")) extension = "xlsx";
                    else if (mime.contains("presentationml")) extension = "pptx";
                    else if (mime.equals("text/csv")) extension = "csv";
                    else if (mime.equals("application/json")) extension = "json";
                    else if (mime.equals("text/markdown")) extension = "md";
                    else extension = "txt";
                }
                File target = new File(mediaDir(), "gen-" + UUID.randomUUID() + "." + extension);
                try (FileOutputStream out = new FileOutputStream(target)) {
                    out.write(bytes);
                }
                String mime = requestedMime != null && !requestedMime.trim().isEmpty()
                        ? requestedMime.trim()
                        : mimeForExtension(extension);
                if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
                call.resolve(fileResult(target, mime));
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
                    "audio/*", "video/*", "application/pdf",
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

    @PluginMethod
    public void pickImages(PluginCall call) {
        if (imagePickLauncher == null) {
            call.reject("无法打开图片选择器");
            return;
        }
        if (pendingImagePickId != null) {
            call.reject("请先完成当前的图片选择。");
            return;
        }
        call.setKeepAlive(true);
        pendingImagePickId = call.getCallbackId();
        try {
            imagePickLauncher.launch(
                    new PickVisualMediaRequest.Builder()
                            .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE)
                            .build());
        } catch (Exception e) {
            pendingImagePickId = null;
            call.reject("无法打开图片选择器：" + e.getMessage());
        }
    }

    @PluginMethod
    public void takePhoto(PluginCall call) {
        if (takePictureLauncher == null) {
            call.reject("无法打开相机");
            return;
        }
        if (pendingPhotoId != null) {
            call.reject("请先完成当前的拍照。");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), "lume-camera");
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            long cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
            File[] old = dir.listFiles();
            if (old != null) {
                for (File f : old) {
                    if (f.isFile() && f.lastModified() < cutoff) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            File photo = new File(dir, "photo-" + UUID.randomUUID() + ".jpg");
            Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    photo);
            call.setKeepAlive(true);
            pendingPhotoId = call.getCallbackId();
            pendingPhotoFile = photo;
            takePictureLauncher.launch(uri);
        } catch (Exception e) {
            pendingPhotoId = null;
            pendingPhotoFile = null;
            call.reject("无法打开相机：" + e.getMessage());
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
        String downloadId = call.getString("requestId");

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
        Request request = builder.build();
        boolean authenticatedVideo = kind.equals("video") && request.header("Authorization") != null;
        OkHttpClient.Builder clientBuilder = httpClient.newBuilder()
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS);
        if (authenticatedVideo) {
            // Redirected downloads may use signed CDN URLs. The provider
            // credential belongs only to the original scheme, host and port.
            clientBuilder.addNetworkInterceptor(chain -> {
                Request target = chain.request();
                if (request.url().scheme().equals(target.url().scheme())
                        && request.url().host().equals(target.url().host())
                        && request.url().port() == target.url().port()) return chain.proceed(target);
                return chain.proceed(target.newBuilder().removeHeader("Authorization").build());
            });
        }
        Call download = clientBuilder.build().newCall(request);
        if (downloadId != null && !downloadId.isEmpty()) mediaDownloads.put(downloadId, download);
        download.enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                if (downloadId != null) mediaDownloads.remove(downloadId, c);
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
                    if (authenticatedVideo && !mime.isEmpty() && !mime.startsWith("video/")
                            && !mime.equals("application/octet-stream") && !mime.equals("binary/octet-stream")
                            && !mime.equals("application/mp4")) {
                        call.reject("invalid_video_content");
                        return;
                    }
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
                    try {
                        long total = 0;
                        try (InputStream in = responseBody.byteStream();
                             OutputStream out = new FileOutputStream(tmp)) {
                            byte[] buffer = new byte[64 * 1024];
                            int read;
                            while ((read = in.read(buffer)) != -1) {
                                total += read;
                                if (total > maxBytes) {
                                    call.reject("video_too_large");
                                    return;
                                }
                                out.write(buffer, 0, read);
                            }
                        }
                        if (c.isCanceled()) {
                            call.reject("download_cancelled");
                            return;
                        }
                        if (total == 0 || !tmp.renameTo(target)) {
                            call.reject("save_failed");
                            return;
                        }
                        call.resolve(fileResult(target, mimeForExtension(extension)));
                    } finally {
                        //noinspection ResultOfMethodCallIgnored
                        tmp.delete();
                    }
                } catch (IOException e) {
                    call.reject("download_failed: " + e.getMessage());
                } finally {
                    if (downloadId != null) mediaDownloads.remove(downloadId, c);
                }
            }
        });
    }

    @PluginMethod
    public void cancelMediaDownload(PluginCall call) {
        String id = call.getString("requestId");
        Call download = id == null ? null : mediaDownloads.remove(id);
        if (download != null) download.cancel();
        call.resolve();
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

    // ---------------------------------------------------------------------
    // SAF directory tools (Stage 3): user-authorized folders for read/write.
    // ---------------------------------------------------------------------

    @PluginMethod
    public void pickDirectory(PluginCall call) {
        if (treeLauncher == null) {
            call.reject("无法打开目录选择器");
            return;
        }
        if (pendingTreePickId != null) {
            call.reject("请先完成当前的目录选择。");
            return;
        }
        call.setKeepAlive(true);
        pendingTreePickId = call.getCallbackId();
        try {
            treeLauncher.launch(null);
        } catch (Exception e) {
            pendingTreePickId = null;
            call.reject("无法打开目录选择器：" + e.getMessage());
        }
    }

    private void handlePickedTree(PluginCall call, Uri uri) {
        executor.execute(() -> {
            try {
                ContentResolver resolver = getContext().getContentResolver();
                int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                try {
                    resolver.takePersistableUriPermission(uri, flags);
                } catch (SecurityException e) {
                    resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                String rootId = DocumentsContract.getTreeDocumentId(uri);
                DocRef root = queryDocument(uri, DocumentsContract.buildDocumentUriUsingTree(uri, rootId));
                JSObject ret = new JSObject();
                ret.put("uri", uri.toString());
                ret.put("name", root != null && root.name != null && !root.name.isEmpty() ? root.name : "已授权目录");
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("pick_directory_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void persistedDirectories(PluginCall call) {
        executor.execute(() -> {
            try {
                JSArray list = new JSArray();
                for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
                    Uri uri = permission.getUri();
                    if (!DocumentsContract.isTreeUri(uri)) continue;
                    String name = "已授权目录";
                    try {
                        String rootId = DocumentsContract.getTreeDocumentId(uri);
                        DocRef root = queryDocument(uri, DocumentsContract.buildDocumentUriUsingTree(uri, rootId));
                        if (root != null && root.name != null && !root.name.isEmpty()) name = root.name;
                    } catch (Exception ignored) {
                        // Directory may have been removed; still report the stale grant.
                    }
                    JSObject item = new JSObject();
                    item.put("uri", uri.toString());
                    item.put("name", name);
                    item.put("readable", permission.isReadPermission());
                    item.put("writable", permission.isWritePermission());
                    list.put(item);
                }
                JSObject ret = new JSObject();
                ret.put("directories", list);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("list_permissions_failed: " + e.getMessage());
            }
        });
    }

    private TreeInfo requireTree(String treeUriText) throws IOException {
        if (treeUriText == null || treeUriText.trim().isEmpty()) {
            throw new IOException("未指定已授权目录");
        }
        Uri treeUri = Uri.parse(treeUriText.trim());
        boolean tree = false;
        try {
            tree = DocumentsContract.isTreeUri(treeUri);
        } catch (Exception ignored) {
            // fall through
        }
        if (!tree) throw new IOException("不是有效的目录授权");
        boolean granted = false;
        for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (permission.getUri().equals(treeUri)
                    && permission.isReadPermission()
                    && permission.isWritePermission()) {
                granted = true;
                break;
            }
        }
        if (!granted) throw new IOException("该目录尚未授权或授权已失效，请在设置中重新添加");
        TreeInfo info = new TreeInfo();
        info.treeUri = treeUri;
        info.resolver = getContext().getContentResolver();
        info.rootId = DocumentsContract.getTreeDocumentId(treeUri);
        return info;
    }

    private DocRef queryDocument(Uri treeUri, Uri documentUri) {
        try (Cursor cursor = getContext().getContentResolver().query(
                documentUri,
                new String[]{
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_SIZE,
                        DocumentsContract.Document.COLUMN_LAST_MODIFIED
                },
                null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) return null;
            DocRef ref = new DocRef();
            ref.id = cursor.getString(0);
            ref.name = cursor.getString(1);
            ref.mime = cursor.getString(2);
            ref.size = cursor.isNull(3) ? 0 : cursor.getLong(3);
            ref.modified = cursor.isNull(4) ? 0 : cursor.getLong(4);
            return ref;
        } catch (Exception e) {
            return null;
        }
    }

    private List<DocRef> listChildDocs(TreeInfo tree, String parentId) throws IOException {
        List<DocRef> out = new ArrayList<>();
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(tree.treeUri, parentId);
        try (Cursor cursor = tree.resolver.query(
                childrenUri,
                new String[]{
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_SIZE,
                        DocumentsContract.Document.COLUMN_LAST_MODIFIED
                },
                null, null, null)) {
            if (cursor == null) return out;
            while (cursor.moveToNext()) {
                DocRef ref = new DocRef();
                ref.id = cursor.getString(0);
                ref.name = cursor.getString(1);
                ref.mime = cursor.getString(2);
                ref.size = cursor.isNull(3) ? 0 : cursor.getLong(3);
                ref.modified = cursor.isNull(4) ? 0 : cursor.getLong(4);
                out.add(ref);
            }
        } catch (SecurityException e) {
            throw new IOException("没有访问该目录的权限，请重新授权");
        }
        return out;
    }

    private static List<String> normalizeSegments(String path) throws IOException {
        String value = path == null ? "" : path.replace('\\', '/').trim();
        List<String> segments = new ArrayList<>();
        for (String part : value.split("/")) {
            String segment = part.trim();
            if (segment.isEmpty() || ".".equals(segment)) continue;
            if ("..".equals(segment) || segment.indexOf('\0') >= 0 || segment.length() > 200) {
                throw new IOException("路径不合法");
            }
            segments.add(segment);
            if (segments.size() > MAX_PATH_SEGMENTS) throw new IOException("路径层级过多");
        }
        return segments;
    }

    private DocRef resolvePath(TreeInfo tree, String path, boolean mustExist) throws IOException {
        List<String> segments = normalizeSegments(path);
        String currentId = tree.rootId;
        DocRef current = queryDocument(tree.treeUri, DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, currentId));
        if (current == null) {
            current = new DocRef();
            current.id = currentId;
            current.name = "";
            current.mime = DocumentsContract.Document.MIME_TYPE_DIR;
        }
        for (int i = 0; i < segments.size(); i++) {
            String segment = segments.get(i);
            String folderMime = current.mime;
            if (!DocumentsContract.Document.MIME_TYPE_DIR.equals(folderMime)) {
                throw new IOException("路径中的某一段不是目录：" + segment);
            }
            DocRef next = null;
            for (DocRef child : listChildDocs(tree, currentId)) {
                if (segment.equals(child.name)) {
                    next = child;
                    break;
                }
            }
            if (next == null) {
                if (!mustExist && i == segments.size() - 1) return null;
                throw new IOException("找不到路径：" + String.join("/", segments));
            }
            current = next;
            currentId = next.id;
        }
        return current;
    }

    private DocRef resolveDir(TreeInfo tree, String path) throws IOException {
        DocRef ref = resolvePath(tree, path, true);
        if (!DocumentsContract.Document.MIME_TYPE_DIR.equals(ref.mime)) {
            throw new IOException("目标不是目录：" + path);
        }
        return ref;
    }

    private static String pathJoin(String parent, String name) {
        if (parent == null || parent.isEmpty()) return name;
        return parent.endsWith("/") ? parent + name : parent + "/" + name;
    }

    private static String parentPath(List<String> segments) {
        if (segments.size() <= 1) return "";
        return String.join("/", segments.subList(0, segments.size() - 1));
    }

    private static JSObject docJson(DocRef ref, String relativePath) {
        JSObject item = new JSObject();
        item.put("name", ref.name);
        item.put("path", relativePath);
        item.put("isDirectory", DocumentsContract.Document.MIME_TYPE_DIR.equals(ref.mime));
        item.put("mime", ref.mime == null ? "" : ref.mime);
        item.put("size", ref.size);
        item.put("modified", ref.modified);
        return item;
    }

    private static String mimeFromName(String name) {
        if (name == null) return "application/octet-stream";
        String extension = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0 && dot < name.length() - 1) extension = name.substring(dot + 1).toLowerCase();
        switch (extension) {
            case "txt": case "log": return "text/plain";
            case "md": case "markdown": return "text/markdown";
            case "csv": return "text/csv";
            case "json": return "application/json";
            case "html": case "htm": return "text/html";
            case "xml": return "application/xml";
            case "js": case "mjs": return "text/javascript";
            case "ts": case "tsx": case "jsx": return "text/plain";
            case "py": return "text/x-python";
            case "java": return "text/x-java";
            case "css": return "text/css";
            case "yaml": case "yml": return "text/yaml";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "gif": return "image/gif";
            case "mp4": return "video/mp4";
            case "webm": return "video/webm";
            case "mov": return "video/quicktime";
            case "mp3": return "audio/mpeg";
            case "m4a": return "audio/mp4";
            case "wav": return "audio/wav";
            case "ogg": return "audio/ogg";
            case "pdf": return "application/pdf";
            case "docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            default: return "application/octet-stream";
        }
    }

    private static boolean isReadableText(String mime, String name) {
        String value = mime == null ? "" : mime.toLowerCase();
        if (value.startsWith("text/")) return true;
        if (value.equals("application/json") || value.equals("application/xml")
                || value.equals("application/javascript") || value.equals("application/x-javascript")
                || value.equals("application/x-yaml") || value.equals("application/yaml")) return true;
        String lower = name == null ? "" : name.toLowerCase();
        String[] exts = {".txt", ".md", ".markdown", ".csv", ".json", ".xml", ".html", ".htm",
                ".js", ".mjs", ".ts", ".tsx", ".jsx", ".py", ".java", ".kt", ".css", ".yml",
                ".yaml", ".log", ".srt", ".ini", ".conf", ".sh", ".bat", ".sql"};
        for (String ext : exts) if (lower.endsWith(ext)) return true;
        return false;
    }

    @PluginMethod
    public void listDirectory(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path", "");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                DocRef dir = resolveDir(tree, path);
                List<DocRef> children = listChildDocs(tree, dir.id);
                children.sort((a, b) -> {
                    boolean ad = DocumentsContract.Document.MIME_TYPE_DIR.equals(a.mime);
                    boolean bd = DocumentsContract.Document.MIME_TYPE_DIR.equals(b.mime);
                    if (ad != bd) return ad ? -1 : 1;
                    return (a.name == null ? "" : a.name).compareToIgnoreCase(b.name == null ? "" : b.name);
                });
                JSArray entries = new JSArray();
                for (DocRef child : children) {
                    entries.put(docJson(child, pathJoin(path, child.name)));
                }
                JSObject ret = new JSObject();
                ret.put("path", path == null ? "" : path);
                ret.put("entries", entries);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("list_directory_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void readTextFile(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        final long maxBytes = Math.max(1, Math.min(call.getLong("maxBytes", 256L * 1024), MAX_TEXT_READ_BYTES));
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                DocRef ref = resolvePath(tree, path, true);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(ref.mime)) {
                    call.reject("not_a_file");
                    return;
                }
                if (!isReadableText(ref.mime, ref.name)) {
                    call.reject("unsupported_file: 仅支持读取文本类文件");
                    return;
                }
                if (ref.size > maxBytes) {
                    // Read the beginning but tell the model where it was cut.
                }
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, ref.id);
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                boolean truncated = false;
                try (InputStream in = tree.resolver.openInputStream(docUri)) {
                    if (in == null) {
                        call.reject("read_failed");
                        return;
                    }
                    byte[] chunk = new byte[16 * 1024];
                    int read;
                    while ((read = in.read(chunk)) != -1) {
                        int remain = (int) (maxBytes - buffer.size());
                        if (remain <= 0) {
                            truncated = true;
                            break;
                        }
                        buffer.write(chunk, 0, Math.min(read, remain));
                        if (read > remain) {
                            truncated = true;
                            break;
                        }
                    }
                }
                byte[] bytes = buffer.toByteArray();
                String text = new String(bytes, StandardCharsets.UTF_8);
                JSObject ret = new JSObject();
                ret.put("path", path);
                ret.put("text", text);
                ret.put("bytes", bytes.length);
                ret.put("truncated", truncated);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("read_failed: " + e.getMessage());
            }
        });
    }

    private void writeBytesAtPath(PluginCall call, String uriText, String filePath, byte[] bytes, String mime) {
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> segments = normalizeSegments(filePath);
                if (segments.isEmpty()) {
                    call.reject("invalid_path");
                    return;
                }
                String name = segments.get(segments.size() - 1);
                String parent = parentPath(segments);
                DocRef parentDir = resolveDir(tree, parent);
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, parentDir.id);
                DocRef existing = null;
                for (DocRef child : listChildDocs(tree, parentDir.id)) {
                    if (name.equals(child.name)) {
                        existing = child;
                        break;
                    }
                }
                Uri targetUri;
                if (existing != null) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(existing.mime)) {
                        call.reject("is_directory");
                        return;
                    }
                    targetUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, existing.id);
                } else {
                    targetUri = DocumentsContract.createDocument(
                            tree.resolver, parentUri, mime == null ? mimeFromName(name) : mime, name);
                    if (targetUri == null) {
                        call.reject("create_failed");
                        return;
                    }
                }
                try (OutputStream out = tree.resolver.openOutputStream(targetUri, "wt")) {
                    if (out == null) {
                        call.reject("write_failed");
                        return;
                    }
                    out.write(bytes);
                    out.flush();
                } catch (Exception e) {
                    call.reject("write_failed: " + e.getMessage());
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", segments));
                ret.put("bytes", bytes.length);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("write_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void writeTextFile(PluginCall call) {
        String content = call.getString("content", "");
        String filePath = call.getString("path");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("invalid_path");
            return;
        }
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_SAF_WRITE_BYTES) {
            call.reject("file_too_large");
            return;
        }
        List<String> segments;
        try {
            segments = normalizeSegments(filePath);
        } catch (IOException e) {
            call.reject("invalid_path");
            return;
        }
        String name = segments.isEmpty() ? "" : segments.get(segments.size() - 1);
        writeBytesAtPath(call, call.getString("uri"), filePath, bytes, mimeFromName(name));
    }

    @PluginMethod
    public void writeBase64File(PluginCall call) {
        String base64 = call.getString("base64");
        String filePath = call.getString("path");
        String mime = call.getString("mime");
        if (base64 == null || base64.isEmpty() || filePath == null || filePath.trim().isEmpty()) {
            call.reject("missing_data");
            return;
        }
        byte[] bytes;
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
        if (bytes.length > MAX_SAF_WRITE_BYTES) {
            call.reject("file_too_large");
            return;
        }
        writeBytesAtPath(call, call.getString("uri"), filePath, bytes, mime);
    }

    @PluginMethod
    public void createDirectory(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> segments = normalizeSegments(path);
                if (segments.isEmpty()) {
                    call.reject("invalid_path");
                    return;
                }
                String name = segments.get(segments.size() - 1);
                String parent = parentPath(segments);
                DocRef parentDir = resolveDir(tree, parent);
                for (DocRef child : listChildDocs(tree, parentDir.id)) {
                    if (name.equals(child.name)) {
                        if (DocumentsContract.Document.MIME_TYPE_DIR.equals(child.mime)) {
                            JSObject ret = new JSObject();
                            ret.put("path", String.join("/", segments));
                            ret.put("existed", true);
                            call.resolve(ret);
                            return;
                        }
                        call.reject("file_exists");
                        return;
                    }
                }
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, parentDir.id);
                Uri created = DocumentsContract.createDocument(
                        tree.resolver, parentUri, DocumentsContract.Document.MIME_TYPE_DIR, name);
                if (created == null) {
                    call.reject("create_failed");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", segments));
                ret.put("existed", false);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("create_directory_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void deletePath(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> segments = normalizeSegments(path);
                if (segments.isEmpty()) {
                    call.reject("cannot_delete_root");
                    return;
                }
                DocRef ref = resolvePath(tree, path, true);
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, ref.id);
                boolean deleted = DocumentsContract.deleteDocument(tree.resolver, docUri);
                if (!deleted) {
                    call.reject("delete_failed");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", segments));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("delete_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void renamePath(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        final String newName = call.getString("newName");
        executor.execute(() -> {
            try {
                if (newName == null || newName.trim().isEmpty() || newName.contains("/")
                        || newName.contains("\\") || ".".equals(newName) || "..".equals(newName)
                        || newName.indexOf('\0') >= 0) {
                    call.reject("invalid_name");
                    return;
                }
                TreeInfo tree = requireTree(uriText);
                List<String> segments = normalizeSegments(path);
                if (segments.isEmpty()) {
                    call.reject("cannot_rename_root");
                    return;
                }
                DocRef ref = resolvePath(tree, path, true);
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, ref.id);
                Uri renamed = DocumentsContract.renameDocument(tree.resolver, docUri, newName.trim());
                String parent = parentPath(segments);
                JSObject ret = new JSObject();
                ret.put("path", pathJoin(parent, newName.trim()));
                ret.put("uri", renamed == null ? "" : renamed.toString());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("rename_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void searchFiles(PluginCall call) {
        final String uriText = call.getString("uri");
        final String query = call.getString("query", "");
        final int maxResults = Math.max(1, Math.min(call.getInt("maxResults", 30), 100));
        final int maxDepth = Math.max(1, Math.min(call.getInt("maxDepth", 8), 12));
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                String needle = query == null ? "" : query.toLowerCase();
                JSArray entries = new JSArray();
                Deque<Object[]> queue = new ArrayDeque<>();
                queue.add(new Object[]{tree.rootId, "", 0});
                int visited = 0;
                boolean truncated = false;
                while (!queue.isEmpty()) {
                    Object[] item = queue.poll();
                    String parentId = (String) item[0];
                    String parentPathValue = (String) item[1];
                    int depth = (Integer) item[2];
                    if (depth > maxDepth) {
                        truncated = true;
                        continue;
                    }
                    for (DocRef child : listChildDocs(tree, parentId)) {
                        visited++;
                        if (visited > 3000) {
                            truncated = true;
                            queue.clear();
                            break;
                        }
                        String childPath = pathJoin(parentPathValue, child.name);
                        boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(child.mime);
                        if (needle.isEmpty() || (child.name != null && child.name.toLowerCase().contains(needle))) {
                            entries.put(docJson(child, childPath));
                            if (entries.length() >= maxResults) {
                                truncated = true;
                                queue.clear();
                                break;
                            }
                        }
                        if (isDir && depth < maxDepth) queue.add(new Object[]{child.id, childPath, depth + 1});
                    }
                }
                JSObject ret = new JSObject();
                ret.put("entries", entries);
                ret.put("truncated", truncated);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("search_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveMediaToDirectory(PluginCall call) {
        final String id = call.getString("id");
        final String uriText = call.getString("uri");
        final String filePath = call.getString("path");
        File source = resolveMedia(id);
        if (source == null) source = resolveAttachment(id);
        if (source == null || !source.isFile()) {
            call.reject("not_found");
            return;
        }
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("invalid_path");
            return;
        }
        final File sourceFile = source;
        final String mime = call.getString("mime");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> segments = normalizeSegments(filePath);
                if (segments.isEmpty()) {
                    call.reject("invalid_path");
                    return;
                }
                String name = segments.get(segments.size() - 1);
                String parent = parentPath(segments);
                DocRef parentDir = resolveDir(tree, parent);
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, parentDir.id);
                DocRef existing = null;
                for (DocRef child : listChildDocs(tree, parentDir.id)) {
                    if (name.equals(child.name)) {
                        existing = child;
                        break;
                    }
                }
                Uri targetUri;
                if (existing != null) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(existing.mime)) {
                        call.reject("is_directory");
                        return;
                    }
                    targetUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, existing.id);
                } else {
                    String finalMime = mime == null || mime.isEmpty() ? mimeFromName(name) : mime;
                    targetUri = DocumentsContract.createDocument(tree.resolver, parentUri, finalMime, name);
                    if (targetUri == null) {
                        call.reject("create_failed");
                        return;
                    }
                }
                long copied;
                try (InputStream in = new FileInputStream(sourceFile);
                     OutputStream out = tree.resolver.openOutputStream(targetUri, "wt")) {
                    if (out == null) {
                        call.reject("write_failed");
                        return;
                    }
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    copied = 0;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        copied += read;
                    }
                    out.flush();
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", segments));
                ret.put("bytes", copied);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("save_media_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void copyPath(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        final String target = call.getString("target");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> sourceSegments = normalizeSegments(path);
                List<String> targetSegments = normalizeSegments(target);
                if (sourceSegments.isEmpty() || targetSegments.isEmpty()) {
                    call.reject("invalid_path");
                    return;
                }
                if (sourceSegments.size() == targetSegments.size()
                        && sourceSegments.equals(targetSegments)) {
                    call.reject("same_path");
                    return;
                }
                DocRef source = resolvePath(tree, path, true);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(source.mime)) {
                    call.reject("is_directory: 只能复制文件");
                    return;
                }
                if (resolvePath(tree, target, false) != null) {
                    call.reject("target_exists");
                    return;
                }
                String targetParentPath = parentPath(targetSegments);
                DocRef targetParent = resolveDir(tree, targetParentPath);
                String targetName = targetSegments.get(targetSegments.size() - 1);
                Uri sourceUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, source.id);
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, targetParent.id);
                Uri created = DocumentsContract.createDocument(
                        tree.resolver, parentUri, mimeFromName(targetName), targetName);
                if (created == null) {
                    call.reject("copy_failed");
                    return;
                }
                try (InputStream in = tree.resolver.openInputStream(sourceUri);
                     OutputStream out = tree.resolver.openOutputStream(created, "wt")) {
                    if (in == null || out == null) {
                        call.reject("copy_failed");
                        return;
                    }
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                } catch (Exception copyError) {
                    DocumentsContract.deleteDocument(tree.resolver, created);
                    throw copyError;
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", targetSegments));
                ret.put("uri", created.toString());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("copy_failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void movePath(PluginCall call) {
        final String uriText = call.getString("uri");
        final String path = call.getString("path");
        final String target = call.getString("target");
        executor.execute(() -> {
            try {
                TreeInfo tree = requireTree(uriText);
                List<String> sourceSegments = normalizeSegments(path);
                List<String> targetSegments = normalizeSegments(target);
                if (sourceSegments.isEmpty() || targetSegments.isEmpty()) {
                    call.reject("invalid_path");
                    return;
                }
                DocRef source = resolvePath(tree, path, true);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(source.mime)) {
                    call.reject("is_directory: 只能移动文件");
                    return;
                }
                if (sourceSegments.equals(targetSegments)) {
                    call.reject("same_path");
                    return;
                }
                if (resolvePath(tree, target, false) != null) {
                    call.reject("target_exists");
                    return;
                }
                String sourceParentPath = parentPath(sourceSegments);
                String targetParentPath = parentPath(targetSegments);
                DocRef sourceParent = resolveDir(tree, sourceParentPath);
                DocRef targetParent = resolveDir(tree, targetParentPath);
                String targetName = targetSegments.get(targetSegments.size() - 1);
                Uri sourceUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, source.id);
                Uri sourceParentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, sourceParent.id);
                Uri targetParentUri = DocumentsContract.buildDocumentUriUsingTree(tree.treeUri, targetParent.id);
                Uri resultUri = null;
                try {
                    resultUri = DocumentsContract.moveDocument(
                            tree.resolver, sourceUri, sourceParentUri, targetParentUri);
                } catch (Exception ignored) {
                    resultUri = null;
                }
                if (resultUri == null) {
                    // Some document providers do not implement moveDocument. Fall back to copy + delete.
                    Uri created = DocumentsContract.createDocument(
                            tree.resolver, targetParentUri, mimeFromName(targetName), targetName);
                    if (created == null) {
                        call.reject("move_failed");
                        return;
                    }
                    try (InputStream in = tree.resolver.openInputStream(sourceUri);
                         OutputStream out = tree.resolver.openOutputStream(created, "wt")) {
                        if (in == null || out == null) {
                            call.reject("move_failed");
                            return;
                        }
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                        }
                        out.flush();
                    }
                    boolean deleted = DocumentsContract.deleteDocument(tree.resolver, sourceUri);
                    if (!deleted) {
                        DocumentsContract.deleteDocument(tree.resolver, created);
                        call.reject("move_failed: 无法删除原文件");
                        return;
                    }
                    resultUri = created;
                } else if (!source.name.equals(targetName)) {
                    Uri renamed = null;
                    try {
                        renamed = DocumentsContract.renameDocument(tree.resolver, resultUri, targetName);
                    } catch (Exception ignored) {
                        renamed = null;
                    }
                    if (renamed == null) {
                        // Move succeeded but rename did not; move it back so the tree stays consistent.
                        try {
                            DocumentsContract.moveDocument(tree.resolver, resultUri, targetParentUri, sourceParentUri);
                        } catch (Exception ignored) {
                            /* Report the rename failure below. */
                        }
                        call.reject("rename_failed");
                        return;
                    }
                    resultUri = renamed;
                }
                JSObject ret = new JSObject();
                ret.put("path", String.join("/", targetSegments));
                ret.put("uri", resultUri.toString());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("move_failed: " + e.getMessage());
            }
        });
    }
}
