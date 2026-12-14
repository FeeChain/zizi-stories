package app.zizistories;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Offline WebView host. The page never sees an API key: it asks this activity to send a request,
 * and the key is attached here, only for the origin it was entered for. Response bodies are
 * written to the cache and handed back as a same-origin asset URL, so large image payloads do
 * not pass through evaluateJavascript.
 */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/assets/index.html";
    private static final int PICK_FILE = 101, SAVE_FILE = 102;
    private static final long MAX_RESPONSE = 32L * 1024 * 1024;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingExport;
    private KeyVault vault;
    private boolean debuggable;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);

    private static final class UserError extends Exception {
        UserError(String message) { super(message); }
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        vault = new KeyVault(this);
        debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (debuggable) WebView.setWebContentsDebuggingEnabled(true);
        int paper = Color.rgb(250, 247, 240);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(paper);
        web = new WebView(this);
        web.setBackgroundColor(paper);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        setContentView(frame);
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(paper);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Only files the parent picks in the system picker.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "ZiziAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return localAsset(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                boolean image = false;
                for (String type : params.getAcceptTypes()) if (type != null && type.startsWith("image")) image = true;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                if (image) intent.setType("image/*");
                else {
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
                }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivityForResult(intent, PICK_FILE); }
                catch (Exception e) { fileCallback.onReceiveValue(null); fileCallback = null; toast("这部手机没有可用的文件选择器。"); }
                return true;
            }
        });
        web.loadUrl(HOME);
    }

    private static boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost()) && url.getPath() != null && url.getPath().startsWith("/assets/");
    }

    private File responses() { return new File(getCacheDir(), "responses"); }

    private WebResourceResponse localAsset(Uri url) {
        if (!isLocal(url)) return missing();
        String path = url.getPath().substring("/assets/".length());
        if (path.isEmpty() || path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) return missing();
        try {
            InputStream stream;
            if (path.matches("resp-[0-9]{1,20}\\.(json|png|jpg|webp|gif)")) {
                final File payload = new File(responses(), path);
                stream = new FilterInputStream(new FileInputStream(payload)) {
                    @Override public void close() throws java.io.IOException {
                        try { super.close(); } finally { payload.delete(); }
                    }
                };
            } else stream = getAssets().open("www/" + path);
            HashMap<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime(path), "UTF-8", 200, "OK", headers, stream);
        } catch (Exception e) { return missing(); }
    }

    private static String mime(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        return "application/octet-stream";
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    /** https only. Debug builds may also talk to a mock server on the development computer. */
    private String originOf(URL url) throws UserError {
        String scheme = url.getProtocol().toLowerCase(Locale.ROOT), host = url.getHost().toLowerCase(Locale.ROOT);
        boolean devHost = "10.0.2.2".equals(host) || "127.0.0.1".equals(host) || "localhost".equals(host);
        if (url.getUserInfo() != null || host.isEmpty()) throw new UserError("服务地址不正确。");
        if (!"https".equals(scheme) && !(debuggable && "http".equals(scheme) && devHost)) throw new UserError("服务地址必须以 https:// 开头。");
        int port = url.getPort();
        boolean defaultPort = port == -1 || ("https".equals(scheme) && port == 443) || ("http".equals(scheme) && port == 80);
        return scheme + "://" + host + (defaultPort ? "" : ":" + port);
    }

    private File writeResponse(String id, String ext, InputStream input) throws Exception {
        File folder = responses();
        if (!folder.isDirectory() && !folder.mkdirs()) throw new UserError("手机空间不足。");
        File[] stale = folder.listFiles();
        if (stale != null) for (File f : stale) if (System.currentTimeMillis() - f.lastModified() > 3600000L) f.delete();
        File part = new File(folder, "resp-" + id + ".part"), ready = new File(folder, "resp-" + id + "." + ext);
        try (FileOutputStream output = new FileOutputStream(part)) {
            if (input != null) {
                byte[] buffer = new byte[16384];
                long total = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > MAX_RESPONSE) throw new UserError("AI 返回的内容太大了。");
                    output.write(buffer, 0, count);
                }
                input.close();
            }
        } catch (Exception e) { part.delete(); throw e; }
        if (!part.renameTo(ready)) { part.delete(); throw new UserError("手机未能保存返回内容。"); }
        return ready;
    }

    private void deliver(JSONObject result) {
        String script = "window.ziziNative&&window.ziziNative(JSON.parse(" + JSONObject.quote(result.toString()) + "));";
        runOnUiThread(() -> { if (!isFinishing() && !isDestroyed()) web.evaluateJavascript(script, null); });
    }

    private void fail(JSONObject result, Exception error) {
        String message;
        if (error instanceof UserError) message = error.getMessage();
        else if (error instanceof SocketTimeoutException) message = "AI 太久没有回应，请再试一次。";
        else if (error instanceof java.io.IOException) message = "连不上 AI 服务，请检查网络或服务地址。";
        else message = "请求没有成功（" + error.getClass().getSimpleName() + "）。";
        try { result.put("ok", false); result.put("error", message); } catch (Exception ignored) {}
    }

    private void send(String id, String slot, String target, String auth, String headersJson, String body) {
        JSONObject result = new JSONObject();
        HttpURLConnection connection = null;
        try {
            result.put("requestId", id);
            URL url = new URL(target);
            String origin = originOf(url), expected = vault.origin(slot);
            String label = "text".equals(slot) ? "文字" : "图片";
            if (expected == null) throw new UserError("还没有填写" + label + " AI 的 Key，请到「设置」里填写。");
            if (!expected.equals(origin)) throw new UserError("这个 Key 是为 " + expected + " 填写的，和现在的服务地址不一样，请在「设置」里重新填写 Key。");
            String key = vault.key(slot);
            if (key == null) throw new UserError("没有找到 Key，请重新填写。");
            byte[] payload = body.getBytes(StandardCharsets.UTF_8);
            if (payload.length > 4 * 1024 * 1024) throw new UserError("请求内容太大了。");
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(300000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", "application/json");
            if ("x-api-key".equals(auth)) connection.setRequestProperty("x-api-key", key);
            else if ("x-goog-api-key".equals(auth)) connection.setRequestProperty("x-goog-api-key", key); // Gemini's own API.
            else connection.setRequestProperty("Authorization", "Bearer " + key);
            JSONObject extra = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
            for (Iterator<String> names = extra.keys(); names.hasNext(); ) {
                String name = names.next(), value = extra.optString(name, "");
                if (name.matches("anthropic-(version|beta)") && value.matches("[A-Za-z0-9,._-]{1,200}")) connection.setRequestProperty(name, value);
            }
            connection.setFixedLengthStreamingMode(payload.length);
            try (OutputStream output = connection.getOutputStream()) { output.write(payload); }
            int status = connection.getResponseCode();
            InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            File ready = writeResponse(id, "json", input);
            result.put("ok", true);
            result.put("status", status);
            result.put("url", "/assets/" + ready.getName());
        } catch (Exception error) {
            fail(result, error);
        } finally {
            if (connection != null) connection.disconnect();
        }
        deliver(result);
    }

    private void download(String id, String target) {
        JSONObject result = new JSONObject();
        HttpURLConnection connection = null;
        try {
            result.put("requestId", id);
            URL url = new URL(target);
            originOf(url);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(120000);
            connection.setUseCaches(false);
            int status = connection.getResponseCode();
            if (status != 200) throw new UserError("图片下载失败（" + status + "）。");
            String type = String.valueOf(connection.getContentType()).toLowerCase(Locale.ROOT);
            String ext = type.contains("png") ? "png" : type.contains("jpeg") || type.contains("jpg") ? "jpg" : type.contains("webp") ? "webp" : type.contains("gif") ? "gif" : null;
            if (ext == null) throw new UserError("下载到的不是图片。");
            File ready = writeResponse(id, ext, connection.getInputStream());
            result.put("ok", true);
            result.put("status", status);
            result.put("url", "/assets/" + ready.getName());
        } catch (Exception error) {
            fail(result, error);
        } finally {
            if (connection != null) connection.disconnect();
        }
        deliver(result);
    }

    public final class Bridge {
        @JavascriptInterface public String keyInfo() {
            JSONObject info = new JSONObject();
            try {
                info.put("text", vault.origin("text") == null ? JSONObject.NULL : vault.origin("text"));
                info.put("image", vault.origin("image") == null ? JSONObject.NULL : vault.origin("image"));
                info.put("policy", KeyVault.POLICY_SAVED);
            } catch (Exception ignored) {}
            return info.toString();
        }
        @JavascriptInterface public String originFor(String baseUrl) {
            try { return originOf(new URL(baseUrl)); } catch (Exception e) { return ""; }
        }
        /** Returns "" on success, otherwise a message for the parent. */
        @JavascriptInterface public String setKey(String slot, String baseUrl, String key) {
            try {
                if (!KeyVault.validSlot(slot)) throw new UserError("未知的 Key 类型。");
                String value = key == null ? "" : key.trim();
                if (value.length() < 8 || value.length() > 400 || !value.matches("[\\x21-\\x7e]+")) throw new UserError("Key 格式不对，请检查有没有多复制空格或换行。");
                vault.save(slot, originOf(new URL(baseUrl)), value, KeyVault.POLICY_SAVED);
                return "";
            } catch (UserError e) { return e.getMessage(); }
            catch (java.net.MalformedURLException e) { return "服务地址不正确。"; }
            catch (Exception e) { return "手机未能保存 Key（" + e.getClass().getSimpleName() + "）。"; }
        }
        @JavascriptInterface public void deleteKey(String slot) {
            if (KeyVault.validSlot(slot)) vault.delete(slot);
        }
        @JavascriptInterface public void request(String id, String slot, String url, String auth, String headers, String body) {
            if (id == null || !id.matches("[0-9]{1,20}") || !KeyVault.validSlot(slot) || url == null || body == null) return;
            pool.execute(() -> send(id, slot, url, auth, headers, body));
        }
        @JavascriptInterface public void download(String id, String url) {
            if (id == null || !id.matches("[0-9]{1,20}") || url == null) return;
            pool.execute(() -> MainActivity.this.download(id, url));
        }
        @JavascriptInterface public void copyText(String text) {
            if (text == null || text.length() > 200000) return;
            runOnUiThread(() -> {
                ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) { clipboard.setPrimaryClip(ClipData.newPlainText("字字故事", text)); toast("已复制"); }
            });
        }
        @JavascriptInterface public void saveFile(String filename, String text) {
            if (text == null || text.length() > 200 * 1024 * 1024 || filename == null || !filename.matches("[a-zA-Z0-9_.-]{1,120}\\.json")) return;
            runOnUiThread(() -> {
                if (pendingExport != null) { toast("请先完成上一个文件的保存。"); return; }
                pendingExport = text;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, filename);
                try { startActivityForResult(intent, SAVE_FILE); }
                catch (Exception e) { pendingExport = null; toast("未能打开保存位置。"); }
            });
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(resultCode == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null);
            fileCallback = null;
        }
        if (requestCode == SAVE_FILE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingExport != null) {
                try (OutputStream stream = getContentResolver().openOutputStream(data.getData())) {
                    if (stream == null) throw new java.io.IOException("No output");
                    OutputStreamWriter writer = new OutputStreamWriter(stream, StandardCharsets.UTF_8);
                    for (int offset = 0; offset < pendingExport.length(); offset += 8192)
                        writer.write(pendingExport, offset, Math.min(8192, pendingExport.length() - offset));
                    writer.flush();
                    toast("备份已保存。");
                } catch (Exception e) { toast("未能保存文件，请再试一次。"); }
            }
            pendingExport = null;
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(){return !!(window.ziziBack&&window.ziziBack());})()", result -> { if (!"true".equals(result)) finish(); });
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        pool.shutdownNow();
        if (web != null) { web.removeJavascriptInterface("ZiziAndroid"); web.destroy(); }
        super.onDestroy();
    }
}
