package cc.nanpo.xq;

import org.json.JSONArray;
import org.json.JSONObject;

final class UpdateChannel {
    static final long CHECK_INTERVAL_MS = 24L * 60 * 60 * 1000;
    static final String RELEASES = "https://github.com/wxz52155/xq/releases/";
    private static final String STABLE_TAG = "android-v1.0.";
    private static final String PREVIEW_TAG = "android-preview-v1.0.";

    record Release(String tag, int versionCode, boolean preview) {
        String page() { return RELEASES + "tag/" + tag; }
        String manifestUrl() { return RELEASES + "download/" + tag + "/update.json"; }
        String apkUrl() { return RELEASES + "download/" + tag + "/yijian-android.apk"; }
        String previewApkUrl() { return RELEASES + "download/" + tag + "/yijian-android-preview.apk"; }
    }

    static boolean due(long now, long previousCheck) {
        return previousCheck <= 0 || now < previousCheck || now - previousCheck >= CHECK_INTERVAL_MS;
    }

    static Release newest(JSONArray entries, boolean previewInstall, int installedCode) {
        Release newest = null;
        Release stableForPreview = null;
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null || entry.optBoolean("draft")) continue;
            boolean preview = entry.optBoolean("prerelease");
            String tag = entry.optString("tag_name");
            String prefix = preview ? PREVIEW_TAG : STABLE_TAG;
            if (!tag.startsWith(prefix)) continue;
            String patch = tag.substring(prefix.length());
            if (!patch.matches("[1-9][0-9]{0,8}")) continue;
            Release candidate = new Release(tag, 1000 + Integer.parseInt(patch), preview);
            if (preview && !previewInstall) continue;
            if (preview) {
                if (!hasAsset(entry, candidate.previewApkUrl())) continue;
            } else if (!hasAsset(entry, candidate.manifestUrl()) || !hasAsset(entry, candidate.apkUrl())) {
                continue;
            }

            // A preview installation can install the independent stable package at any version.
            if (previewInstall && !preview) {
                if (stableForPreview == null || candidate.versionCode() > stableForPreview.versionCode()) {
                    stableForPreview = candidate;
                }
            } else if (candidate.versionCode() > installedCode &&
                    (newest == null || candidate.versionCode() > newest.versionCode())) {
                newest = candidate;
            }
        }
        return stableForPreview != null ? stableForPreview : newest;
    }

    private static boolean hasAsset(JSONObject release, String url) {
        JSONArray assets = release.optJSONArray("assets");
        if (assets == null) return false;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.optJSONObject(i);
            if (asset != null && "uploaded".equals(asset.optString("state")) &&
                    url.equals(asset.optString("browser_download_url"))) return true;
        }
        return false;
    }
}
