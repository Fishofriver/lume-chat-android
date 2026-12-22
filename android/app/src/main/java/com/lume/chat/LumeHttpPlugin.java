package com.lume.chat;

import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSource;

/**
 * Native HTTP bridge for Lume.
 * postStream forwards line-delimited SSE chunks, postJson/getJson return a
 * complete JSON response, and cancel aborts an in-flight stream.
 */
@CapacitorPlugin(name = "LumeHttp")
public class LumeHttpPlugin extends Plugin {

    private static final String TAG = "LumeHttp";
    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");

    private final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build();

    private final Map<String, Call> calls = new ConcurrentHashMap<>();
    private final java.util.Set<String> preparingMultipart = ConcurrentHashMap.newKeySet();
    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
    private OkHttpClient.Builder requestBuilder(PluginCall call) {
        OkHttpClient.Builder builder = client.newBuilder();
        if (Boolean.TRUE.equals(call.getBoolean("direct", false))) {
            builder.followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false);
        }
        return builder;
    }

    private static void applyHeaders(Request.Builder builder, JSObject headers, String accept, boolean multipart) {
        boolean hasAccept = false;
        if (headers != null) {
            Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String key = it.next();
                if (key == null || (multipart && "Content-Type".equalsIgnoreCase(key))) continue;
                String value = headers.getString(key);
                if (value == null) continue;
                builder.header(key, value);
                if ("Accept".equalsIgnoreCase(key)) hasAccept = true;
            }
        }
        if (!hasAccept) builder.header("Accept", accept);
    }

    @PluginMethod
    public void postStream(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        final String requestId = call.getString("requestId");
        if (requestId == null || requestId.isEmpty()) {
            call.reject("Missing requestId");
            return;
        }
        final String bodyText = call.getString("body", "");
        final JSObject headers = call.getObject("headers");
        final Long timeoutMs = call.getLong("timeoutMs", 0L);

        Request.Builder builder = new Request.Builder()
                .url(url)
                .post(RequestBody.create(bodyText, JSON));
        applyHeaders(builder, headers, "text/event-stream", false);

        OkHttpClient requestClient = (timeoutMs != null && timeoutMs > 0)
                ? client.newBuilder().callTimeout(timeoutMs, TimeUnit.MILLISECONDS).build()
                : client;
        final Call httpCall = requestClient.newCall(builder.build());
        calls.put(requestId, httpCall);

        httpCall.enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                Log.w(TAG, "request failed: " + e.getClass().getSimpleName());
                calls.remove(requestId);
                if (c.isCanceled()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("cancelled", true);
                    call.resolve(ret);
                } else {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                }
            }

            @Override
            public void onResponse(Call c, Response response) {
                try {
                    try (ResponseBody responseBody = response.body()) {
                        if (!response.isSuccessful()) {
                            String error = "";
                            if (responseBody != null) {
                                error = responseBody.string();
                                if (error.length() > 4000) {
                                    error = error.substring(0, 4000);
                                }
                            }
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("status", response.code());
                            ret.put("error", error);
                            call.resolve(ret);
                            return;
                        }
                        if (responseBody == null) {
                            call.reject("Empty response body");
                            return;
                        }
                        int chunkCount = 0;
                        BufferedSource source = responseBody.source();
                        while (true) {
                            if (c.isCanceled()) {
                                break;
                            }
                            String line = source.readUtf8Line();
                            if (line == null) {
                                break;
                            }
                            JSObject event = new JSObject();
                            event.put("requestId", requestId);
                            event.put("text", line + "\n");
                            chunkCount++;
                            notifyListeners("streamChunk", event);
                        }
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        ret.put("chunkCount", chunkCount);
                        ret.put("cancelled", c.isCanceled());
                        call.resolve(ret);
                    }
                } catch (IOException e) {
                    if (c.isCanceled()) {
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        ret.put("cancelled", true);
                        call.resolve(ret);
                    } else {
                        call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                    }
                } catch (RuntimeException e) {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                } finally {
                    calls.remove(requestId);
                }
            }
        });
    }

    @PluginMethod
    public void postJson(PluginCall call) {
        executeJson(call, false);
    }

    @PluginMethod
    public void getJson(PluginCall call) {
        executeJson(call, true);
    }

    private void executeJson(PluginCall call, boolean get) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        final String bodyText = get ? "" : call.getString("body", "");
        final JSObject headers = call.getObject("headers");
        Long requestedTimeout = call.getLong("timeoutMs", 120000L);
        long timeoutMs = (requestedTimeout != null && requestedTimeout > 0) ? requestedTimeout : 120000L;

        Request.Builder builder = new Request.Builder().url(url);
        if (get) {
            builder.get();
        } else {
            builder.post(RequestBody.create(bodyText, JSON));
        }
        applyHeaders(builder, headers, "application/json", false);

        OkHttpClient requestClient = requestBuilder(call)
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build();
        final Call httpCall = requestClient.newCall(builder.build());
        final String cancelId = call.getString("requestId");
        final boolean trackCancel = cancelId != null && !cancelId.isEmpty();
        if (trackCancel) {
            calls.put(cancelId, httpCall);
        }
        httpCall.enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                if (trackCancel) calls.remove(cancelId);
                if (c.isCanceled()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("cancelled", true);
                    call.resolve(ret);
                } else {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                }
            }

            @Override
            public void onResponse(Call c, Response response) {
                try {
                    try (ResponseBody responseBody = response.body()) {
                        String text = responseBody == null ? "" : responseBody.string();
                        JSObject ret = new JSObject();
                        ret.put("ok", response.isSuccessful());
                        ret.put("status", response.code());
                        if (response.isSuccessful()) {
                            ret.put("body", text);
                        } else {
                            ret.put("error", text.length() > 4000 ? text.substring(0, 4000) : text);
                        }
                        call.resolve(ret);
                    }
                } catch (IOException e) {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                } catch (RuntimeException e) {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                } finally {
                    if (trackCancel) calls.remove(cancelId);
                }
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String requestId = call.getString("requestId");
        if (requestId != null) {
            Call httpCall;
            synchronized (preparingMultipart) {
                preparingMultipart.remove(requestId);
                httpCall = calls.remove(requestId);
            }
            if (httpCall != null) {
                httpCall.cancel();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void postMultipart(PluginCall call) {
        final String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        final String fileBase64 = call.getString("fileBase64", "");
        final String fileName = call.getString("fileName", "upload");
        final String fileMime = call.getString("fileMime", "application/octet-stream");
        final String requestedField = call.getString("fileField");
        final String fileField = ("input_reference".equals(requestedField) || "image".equals(requestedField))
                ? requestedField : "file";
        final JSObject headers = call.getObject("headers");
        final JSObject fields = call.getObject("fields");
        final String cancelId = call.getString("requestId");
        final boolean trackCancel = cancelId != null && !cancelId.isEmpty();
        Long requestedTimeout = call.getLong("timeoutMs", 180000L);
        final long timeoutMs = (requestedTimeout != null && requestedTimeout > 0) ? requestedTimeout : 180000L;

        if (trackCancel) {
            synchronized (preparingMultipart) {
                if (calls.containsKey(cancelId) || !preparingMultipart.add(cancelId)) {
                    call.reject("Duplicate request ID");
                    return;
                }
            }
        }

        ioExecutor.execute(() -> {
            try {
                String value = fileBase64.trim();
                if (value.startsWith("data:")) {
                    int comma = value.indexOf(',');
                    value = comma < 0 ? "" : value.substring(comma + 1);
                }
                byte[] bytes = android.util.Base64.decode(value, android.util.Base64.DEFAULT);
                MediaType fileType = MediaType.parse(fileMime);
                MultipartBody.Builder form = new MultipartBody.Builder().setType(MultipartBody.FORM);
                if (fields != null) {
                    Iterator<String> it = fields.keys();
                    while (it.hasNext()) {
                        String key = it.next();
                        String fieldValue = fields.getString(key);
                        if (key != null && fieldValue != null) {
                            form.addFormDataPart(key, fieldValue);
                        }
                    }
                }
                if (!value.isEmpty()) {
                    form.addFormDataPart(fileField, fileName, RequestBody.create(bytes, fileType));
                }
                Request.Builder builder = new Request.Builder().url(url).post(form.build());
                applyHeaders(builder, headers, "application/json", true);

                OkHttpClient requestClient = requestBuilder(call)
                        .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .writeTimeout(Math.max(30000L, timeoutMs), TimeUnit.MILLISECONDS)
                        .build();
                final Call httpCall = requestClient.newCall(builder.build());
                if (trackCancel) {
                    synchronized (preparingMultipart) {
                        if (!preparingMultipart.remove(cancelId)) {
                            JSObject cancelled = new JSObject();
                            cancelled.put("ok", false);
                            cancelled.put("cancelled", true);
                            call.resolve(cancelled);
                            return;
                        }
                        calls.put(cancelId, httpCall);
                    }
                }
                httpCall.enqueue(new Callback() {
                    @Override
                    public void onFailure(Call c, IOException e) {
                        if (trackCancel) calls.remove(cancelId);
                        if (c.isCanceled()) {
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("cancelled", true);
                            call.resolve(ret);
                        } else {
                            call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                        }
                    }

                    @Override
                    public void onResponse(Call c, Response response) {
                        try (ResponseBody responseBody = response.body()) {
                            String text = responseBody == null ? "" : responseBody.string();
                            JSObject ret = new JSObject();
                            ret.put("ok", response.isSuccessful());
                            ret.put("status", response.code());
                            if (response.isSuccessful()) {
                                ret.put("body", text);
                            } else {
                                ret.put("error", text.length() > 4000 ? text.substring(0, 4000) : text);
                            }
                            call.resolve(ret);
                        } catch (IOException | RuntimeException e) {
                            call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                        } finally {
                            if (trackCancel) calls.remove(cancelId);
                        }
                    }
                });
            } catch (Exception e) {
                if (trackCancel) preparingMultipart.remove(cancelId);
                call.reject("multipart_failed: " + e.getMessage());
            }
        });
    }
}
