package cc.nanpo.xq;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class UpdateChannelTest {
    private JSONObject release(String tag, boolean preview, boolean ready) {
        JSONArray assets = new JSONArray();
        if (ready) {
            String base = UpdateChannel.RELEASES + "download/" + tag + "/";
            assets.put(GameState.obj("state", "uploaded", "browser_download_url", base +
                    (preview ? "yijian-android-preview.apk" : "yijian-android.apk")));
            if (!preview) assets.put(GameState.obj("state", "uploaded", "browser_download_url", base + "update.json"));
        }
        return GameState.obj("tag_name", tag, "prerelease", preview, "assets", assets);
    }

    @Test public void checksOnFirstLaunchAndAfter24Hours() {
        long last = 1_000_000;
        assertTrue(UpdateChannel.due(last, 0));
        assertFalse(UpdateChannel.due(last + UpdateChannel.CHECK_INTERVAL_MS - 1, last));
        assertTrue(UpdateChannel.due(last + UpdateChannel.CHECK_INTERVAL_MS, last));
        assertTrue(UpdateChannel.due(last - 1, last));
    }

    @Test public void stableInstallIgnoresPreviewsAndIncompleteReleases() {
        JSONArray entries = new JSONArray()
                .put(release("android-preview-v1.0.25", true, true))
                .put(release("android-v1.0.21", false, false))
                .put(release("android-v1.0.9", false, true))
                .put(release("android-v1.0.12", false, true));
        assertEquals("android-v1.0.12", UpdateChannel.newest(entries, false, 1008).tag());
        assertNull(UpdateChannel.newest(entries, false, 1012));
    }

    @Test public void previewChecksItsOwnChannelOrOffersTheStableDownload() {
        JSONArray entries = new JSONArray().put(release("android-preview-v1.0.8", true, true));
        assertNull(UpdateChannel.newest(entries, true, 1008));
        assertEquals("android-preview-v1.0.8", UpdateChannel.newest(entries, true, 1007).tag());
        entries.put(release("android-v1.0.6", false, true));
        assertEquals("android-v1.0.6", UpdateChannel.newest(entries, true, 1008).tag());
    }
}
