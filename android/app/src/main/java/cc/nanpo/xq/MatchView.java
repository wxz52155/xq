package cc.nanpo.xq;

import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Keeps the board independent of the match controls, especially in landscape. */
final class MatchView {
    final NativeUi ui;
    final LinearLayout root;
    final BoardView board;
    final LinearLayout panel, actions;
    final TextView state, upper, lower, room;
    final boolean wide, immersive;

    MatchView(NativeUi ui, boolean wide, boolean immersive) {
        this.ui = ui;
        this.wide = wide;
        this.immersive = immersive;
        root = wide ? ui.row() : ui.column();
        root.setBackgroundColor(NativeUi.TABLE);
        root.setBaselineAligned(false);

        FrameLayout arena = new FrameLayout(ui.context);
        arena.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xff2a4539, NativeUi.TABLE, 0xff142a25}));
        board = new BoardView(ui.context);
        board.setId(R.id.game_board);
        arena.addView(board, new FrameLayout.LayoutParams(-1, -1));
        upper = playerLabel();
        lower = playerLabel();
        state = ui.text("", wide ? 17 : 13, true);
        room = ui.text("", 13, false);
        room.setTextColor(ui.muted);
        actions = ui.row();
        actions.setMinimumHeight(ui.dp(48));

        if (wide) {
            root.addView(arena, new LinearLayout.LayoutParams(0, -1, 1f));
            if (immersive) {
                panel = null;
                return;
            }
            int screenWidth = ui.context.getResources().getConfiguration().screenWidthDp;
            int panelWidth = Math.max(216, Math.min(336, Math.round(screenWidth * .27f)));
            panel = ui.column();
            panel.setId(R.id.match_panel);
            panel.setBackgroundColor(ui.surface);
            root.addView(panel, new LinearLayout.LayoutParams(ui.dp(panelWidth), -1));
        } else {
            panel = null;
            root.addView(upper, new LinearLayout.LayoutParams(-1, -2));
            root.addView(arena, new LinearLayout.LayoutParams(-1, 0, 1f));
            root.addView(lower, new LinearLayout.LayoutParams(-1, -2));
            if (!immersive) {
                root.addView(actions, new LinearLayout.LayoutParams(-1, -2));
            }
        }
    }

    private TextView playerLabel() {
        TextView view = ui.text("", 14, true);
        view.setMinHeight(ui.dp(39));
        view.setPadding(ui.dp(16), ui.dp(4), ui.dp(16), ui.dp(4));
        view.setMaxLines(2);
        return view;
    }

    void addExit(Runnable exit) {
        FrameLayout arena = (FrameLayout) board.getParent();
        View button = ui.icon(R.drawable.ic_exit_fullscreen, "退出全屏对弈", NativeUi.ON_TABLE, exit);
        button.setId(R.id.full_screen);
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(ui.dp(48), ui.dp(48),
                Gravity.TOP | Gravity.END);
        arena.addView(button, corner);
    }

    void configurePanel(View toolbar, String gameLabel, LinearLayout moveList) {
        panel.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
        panel.addView(ui.divider());
        ScrollView scroll = new ScrollView(ui.context);
        scroll.setFillViewport(true);
        panel.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1f));
        LinearLayout content = ui.column();
        content.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        TextView mode = ui.text(gameLabel, 13, false);
        mode.setTextColor(ui.muted);
        mode.setPadding(ui.dp(8), 0, ui.dp(8), 0);
        content.addView(mode, new LinearLayout.LayoutParams(-1, -2));
        state.setPadding(ui.dp(8), ui.dp(5), ui.dp(8), ui.dp(5));
        state.setMinHeight(ui.dp(30));
        content.addView(state, new LinearLayout.LayoutParams(-1, -2));
        room.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(6));
        content.addView(room, new LinearLayout.LayoutParams(-1, -2));
        content.addView(upper, new LinearLayout.LayoutParams(-1, -2));
        content.addView(lower, new LinearLayout.LayoutParams(-1, -2));
        content.addView(ui.divider());
        content.addView(moveList, new LinearLayout.LayoutParams(-1, -2));
        panel.addView(ui.divider());
        panel.addView(actions, new LinearLayout.LayoutParams(-1, -2));
    }

    void players(String top, String bottom, boolean topActive, boolean bottomActive, boolean facing) {
        stylePlayer(upper, top, topActive, facing && !wide);
        stylePlayer(lower, bottom, bottomActive, false);
    }

    private void stylePlayer(TextView player, String label, boolean active, boolean reverse) {
        player.setText(label);
        player.setTextColor(wide ? (active ? ui.primary : ui.muted)
                : (active ? NativeUi.TABLE_ACCENT : NativeUi.ON_TABLE));
        player.setTypeface(Typeface.create(active ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        player.setRotation(reverse ? 180f : 0f);
        player.setGravity(Gravity.CENTER_VERTICAL | (reverse ? Gravity.END : Gravity.START));
    }
}
