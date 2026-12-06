package cc.nanpo.xq;

import android.app.Instrumentation;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.View;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.android.material.bottomnavigation.BottomNavigationView;
import com.google.android.material.navigationrail.NavigationRailView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class AdaptiveMatchTest {
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();

    @Test public void realMatchUsesSideRailAndNearlyFullHeightBoardInLandscape() throws IOException {
        var context = instrumentation.getTargetContext();
        // Keep the real update notifier from covering the layout while it is being measured and captured.
        assertTrue(context.getSharedPreferences("update-check", 0).edit()
                .putLong("lastReleaseCheck", System.currentTimeMillis()).commit());
        GameState match = GameState.create(true, "ai", 1, true);
        match.move("b2e2");
        match.move("b7e7");
        new Store(context).save(match);
        assertTrue(context.getSharedPreferences("settings", 0).edit().putString("current", match.id).commit());
        Intent launch = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        MainActivity activity = (MainActivity) instrumentation.startActivitySync(launch);
        try {
            rotate(activity, ActivityInfo.SCREEN_ORIENTATION_PORTRAIT, Configuration.ORIENTATION_PORTRAIT);
            await(() -> activity.findViewById(R.id.navigation_bar) instanceof BottomNavigationView);
            instrumentation.runOnMainSync(() -> {
                BoardView board = activity.findViewById(R.id.game_board);
                assertNotNull(board);
                assertTrue("Portrait board should be wide enough for direct touch",
                        board.boardBounds().width() > board.getWidth() * .74f);
            });
            capture("match-portrait.png");

            rotate(activity, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE, Configuration.ORIENTATION_LANDSCAPE);
            await(() -> activity.findViewById(R.id.navigation_bar) instanceof NavigationRailView);
            instrumentation.runOnMainSync(() -> {
                BoardView board = activity.findViewById(R.id.game_board);
                View matchPanel = activity.findViewById(R.id.match_panel);
                View shell = activity.findViewById(R.id.window_shell);
                Rect boardWindow = new Rect();
                Rect panelWindow = new Rect();
                assertNotNull(board);
                assertNotNull(matchPanel);
                assertTrue(board.getGlobalVisibleRect(boardWindow));
                assertTrue(matchPanel.getGlobalVisibleRect(panelWindow));
                assertTrue("The inspector must be to the right of the board", panelWindow.left >= boardWindow.right);
                assertTrue("The board view should use the full unobstructed window height",
                        board.getHeight() >= shell.getHeight() - shell.getPaddingTop() - shell.getPaddingBottom() - 1);
                assertTrue("The drawn board should occupy nearly the full height",
                        board.boardBounds().height() >= board.getHeight() * .86f);
                assertEquals("Rotation must preserve the current match", match.rules().fen(), board.position.fen());
            });
            capture("match-landscape.png");

            instrumentation.runOnMainSync(() -> {
                View fullScreen = activity.findViewById(R.id.full_screen);
                assertNotNull(fullScreen);
                assertTrue(fullScreen.performClick());
                assertNull(activity.findViewById(R.id.navigation_bar));
                assertNull(activity.findViewById(R.id.match_panel));
                assertNotNull(activity.findViewById(R.id.game_board));
                assertTrue(activity.findViewById(R.id.full_screen).performClick());
                assertTrue(activity.findViewById(R.id.navigation_bar) instanceof NavigationRailView);
                View newGame = activity.findViewById(R.id.new_game);
                assertNotNull(newGame);
                assertTrue(newGame.performClick());
                assertNull(activity.findViewById(R.id.game_board));
            });
            capture("new-game-landscape.png");
        } finally {
            instrumentation.runOnMainSync(activity::finish);
        }
    }

    private void rotate(MainActivity activity, int requested, int orientation) {
        instrumentation.runOnMainSync(() -> activity.setRequestedOrientation(requested));
        await(() -> activity.getResources().getConfiguration().orientation == orientation);
    }

    private void await(BooleanSupplier condition) {
        long limit = SystemClock.uptimeMillis() + 10_000;
        AtomicBoolean ready = new AtomicBoolean();
        while (SystemClock.uptimeMillis() < limit) {
            instrumentation.runOnMainSync(() -> ready.set(condition.getAsBoolean()));
            if (ready.get()) {
                instrumentation.waitForIdleSync();
                return;
            }
            SystemClock.sleep(75);
        }
        fail("Android did not finish laying out the requested screen");
    }

    private void capture(String name) throws IOException {
        instrumentation.waitForIdleSync();
        // Allow a completed layout to reach the system compositor.
        SystemClock.sleep(250);
        Bitmap bitmap = instrumentation.getUiAutomation().takeScreenshot();
        assertNotNull(bitmap);
        File file = new File(instrumentation.getTargetContext().getFilesDir(), name);
        try (FileOutputStream output = new FileOutputStream(file)) {
            assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output));
        } finally {
            bitmap.recycle();
        }
    }
}
