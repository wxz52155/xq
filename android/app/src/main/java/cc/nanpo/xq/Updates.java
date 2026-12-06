package cc.nanpo.xq;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Supplier;

public final class Updates {
    private static final String FEED = "https://api.github.com/repos/wxz52155/xq/releases?per_page=30";
    private static final String LAST_CHECK = "lastReleaseCheck";
    private final Activity activity;
    private final SharedPreferences preferences;
    private final Consumer<String> notice;
    private final Supplier<MaterialAlertDialogBuilder> dialogs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final OkHttpClient http = new OkHttpClient.Builder().callTimeout(3, TimeUnit.MINUTES).build();
    private boolean checking, downloading, foreground, awaitingInstall;
    private Runnable pendingPrompt;

    public Updates(Activity activity, Consumer<String> notice, Supplier<MaterialAlertDialogBuilder> dialogs) {
        this.activity = activity;
        this.notice = notice;
        this.dialogs = dialogs;
        preferences = activity.getSharedPreferences("update-check", 0);
    }

    public void check() { check(true); }

    private void check(boolean manual) {
        if (checking || downloading || executor.isShutdown()) return;
        long now = System.currentTimeMillis();
        if (!manual && !UpdateChannel.due(now, preferences.getLong(LAST_CHECK, 0))) return;
        // Space out automatic attempts even when GitHub is temporarily unreachable.
        preferences.edit().putLong(LAST_CHECK, now).apply();
        checking = true;
        if (manual) notice.accept("正在检查 APK 更新…");
        executor.execute(() -> {
            try {
                UpdateChannel.Release release = UpdateChannel.newest(
                        new JSONArray(readText(FEED)), BuildConfig.DEBUG, BuildConfig.VERSION_CODE);
                if (release == null) {
                    if (manual) show(BuildConfig.DEBUG ? "没有可用的新版本" : "当前已是最新版本");
                    return;
                }
                if (BuildConfig.DEBUG) {
                    String title = release.preview() ? "有新版预览可下载" : "弈间正式版已发布";
                    showPrompt(() -> dialogs.get()
                            .setTitle(title)
                            .setMessage("可以在「棋谱」右上角的菜单导出当前棋谱，再导入正式版。")
                            .setNegativeButton("稍后", null)
                            .setPositiveButton("打开下载页", (d, w) ->
                                    activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(release.page()))))
                            .show());
                    return;
                }
                JSONObject manifest = new JSONObject(readText(release.manifestUrl()));
                int version = manifest.getInt("versionCode");
                String url = manifest.getString("url");
                String sha = manifest.getString("sha256");
                if (version != release.versionCode() || !url.equals(release.apkUrl()) ||
                        !sha.matches("[a-f0-9]{64}")) throw new IOException("更新清单校验失败");
                showPrompt(() -> dialogs.get()
                        .setTitle("发现新版 " + manifest.optString("versionName"))
                        .setMessage(manifest.optString("notes", "弈间版本更新") +
                                "\n\n下载后会校验安装包和签名，再由系统询问是否安装。棋谱将保留。")
                        .setNegativeButton("稍后", null)
                        .setPositiveButton("下载更新", (d, w) -> download(url, sha, version))
                        .show());
            } catch (Exception e) {
                if (manual) show("检查更新：" + e.getMessage());
            } finally {
                main.post(() -> checking = false);
            }
        });
    }

    private String readText(String url) throws IOException {
        Request request = new Request.Builder().url(url).header("Accept", "application/json").build();
        try (Response response = http.newCall(request).execute()) {
            if (!response.isSuccessful() || response.body() == null) throw new IOException("更新服务暂不可用");
            try (InputStream in = response.body().byteStream()) {
                return new String(Store.read(in, 1_000_000), StandardCharsets.UTF_8);
            }
        }
    }

    private void download(String url, String checksum, int expectedVersion) {
        if (downloading || executor.isShutdown()) return;
        downloading = true;
        notice.accept("正在下载新版 APK…");
        executor.execute(() -> {
            File temporary = new File(activity.getCacheDir(), "release.apk.part");
            try (Response response = http.newCall(new Request.Builder().url(url).build()).execute()) {
                if (!response.isSuccessful() || response.body() == null) throw new IOException("下载失败");
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                long size = 0;
                try (InputStream in = response.body().byteStream();
                     FileOutputStream out = new FileOutputStream(temporary)) {
                    byte[] block = new byte[65536];
                    int count;
                    while ((count = in.read(block)) != -1) {
                        size += count;
                        if (size > 180L * 1024 * 1024) throw new IOException("安装包过大");
                        hash.update(block, 0, count);
                        out.write(block, 0, count);
                    }
                }
                StringBuilder actual = new StringBuilder();
                for (byte value : hash.digest()) actual.append(String.format("%02x", value));
                if (!actual.toString().equals(checksum)) throw new IOException("安装包完整性校验失败");
                verifyApk(temporary, expectedVersion);
                File target = new File(activity.getCacheDir(), "release.apk");
                if (!temporary.renameTo(target)) throw new IOException("无法保存安装包");
                showPrompt(this::install);
            } catch (Exception e) {
                temporary.delete();
                show("更新未安装：" + e.getMessage());
            } finally {
                main.post(() -> downloading = false);
            }
        });
    }

    private void verifyApk(File file, int expectedVersion) throws Exception {
        PackageManager manager = activity.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo apk = manager.getPackageArchiveInfo(file.getPath(), flags);
        PackageInfo installed = manager.getPackageInfo(activity.getPackageName(), flags);
        if (apk == null || !apk.packageName.equals(activity.getPackageName())) throw new IOException("安装包不属于弈间");
        Signature[] downloadedSigners = signers(apk);
        Signature[] installedSigners = signers(installed);
        if (installedSigners == null || installedSigners.length == 0 ||
                !Arrays.equals(downloadedSigners, installedSigners)) throw new IOException("安装包签名不匹配");
        long version = Build.VERSION.SDK_INT >= 28 ? apk.getLongVersionCode() : apk.versionCode;
        if (version != expectedVersion || version <= BuildConfig.VERSION_CODE) throw new IOException("安装包版本不正确");
    }

    private static Signature[] signers(PackageInfo pkg) {
        if (Build.VERSION.SDK_INT >= 28) return pkg.signingInfo == null ? null : pkg.signingInfo.getApkContentsSigners();
        return pkg.signatures;
    }

    private void install() {
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            dialogs.get()
                    .setTitle("允许安装弈间更新")
                    .setMessage("请在系统设置中允许弈间安装应用，返回后由系统确认安装。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("打开系统设置", (d, w) -> {
                        awaitingInstall = true;
                        activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + activity.getPackageName())));
                    }).show();
            return;
        }
        awaitingInstall = false;
        Uri apk = Uri.parse("content://" + activity.getPackageName() + ".apk/release.apk");
        activity.startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(apk, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
    }

    public void resumed() {
        foreground = true;
        if (awaitingInstall) {
            awaitingInstall = false;
            if (activity.getPackageManager().canRequestPackageInstalls()) install();
        }
        if (pendingPrompt != null) {
            Runnable prompt = pendingPrompt;
            pendingPrompt = null;
            prompt.run();
        }
        check(false);
    }

    public void paused() { foreground = false; }

    private void showPrompt(Runnable prompt) {
        main.post(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            if (foreground) prompt.run();
            else pendingPrompt = prompt;
        });
    }

    private void show(String message) { main.post(() -> notice.accept(message)); }

    public void close() {
        foreground = false;
        pendingPrompt = null;
        http.dispatcher().cancelAll();
        executor.shutdownNow();
    }
}
