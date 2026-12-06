package cc.nanpo.xq;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.bottomnavigation.BottomNavigationView;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.button.MaterialButtonToggleGroup;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;
import com.google.android.material.materialswitch.MaterialSwitch;
import com.google.android.material.navigation.NavigationBarView;
import com.google.android.material.navigationrail.NavigationRailView;
import com.google.android.material.textfield.TextInputEditText;
import com.google.android.material.textfield.TextInputLayout;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

public final class MainActivity extends AppCompatActivity implements RoomClient.Listener {
    private final Handler main=new Handler(Looper.getMainLooper());private final ExecutorService aiExecutor=Executors.newSingleThreadExecutor(),io=Executors.newSingleThreadExecutor();private final NativeEngine engine=new NativeEngine();
    private Future<?> aiJob;private int aiGeneration=0;private SharedPreferences preferences;private Store store;private Sounds sounds;private RoomClient room;private RoomVoice voice;private Updates updates;
    private enum Page { PLAY, LIBRARY, SETTINGS, SETUP }
    private static final String[] LEVELS = {"入门", "简单", "普通", "困难", "大师"};

    private GameState game;
    private NativeUi ui;
    private MatchView match;
    private BoardView board;
    private LinearLayout moveList;
    private Page page = Page.PLAY;
    private Boolean manualFlip;
    private int replay = -1;
    private boolean fullscreen, roomConnected, peerOnline, destroyed;
    private String role = "host", roomStatus = "尚未加入房间", voiceStatus = "麦克风默认关闭";
    private String pendingToken = "", exportText = "", engineStatus = "";
    private JSONObject pending;
    private int setupKind, setupMode, setupLevel, setupPlayer;
    private int[] actionState = {};
    private List<String> lastNotation = Collections.emptyList();
    private String notationKey = "";
    private int renderedReplay = Integer.MIN_VALUE;
    private ScrollView pageScroll;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        preferences = getSharedPreferences("settings", MODE_PRIVATE);
        store = new Store(this);
        game = GameState.create(true, "ai", 1, true);
        String current = preferences.getString("current", "");
        for (GameState savedGame : store.list()) {
            if (savedGame.id.equals(current)) game = savedGame;
        }
        sounds = new Sounds(this);
        sounds.onError = this::notice;
        room = new RoomClient(this, this);
        voice = new RoomVoice(this, signal -> {
            if (signal.has("__microphone")) {
                room.send(GameState.obj("type", "microphone", "enabled", signal.optBoolean("__microphone")));
            } else {
                room.send(GameState.obj("type", "signal", "signal", signal));
            }
        }, message -> {
            voiceStatus = message;
            renderSide();
        });
        updates = new Updates(this, this::notice, this::dialog);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(android.graphics.Color.TRANSPARENT);
            getWindow().setNavigationBarColor(android.graphics.Color.TRANSPARENT);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applySettings();
        buildUi();
        handleIntent(getIntent());
        if (game.mode.equals("online") && room.lastCode().length() == 6) room.join(room.lastCode());
        else scheduleAi(false);
    }

    private boolean setting(String name, boolean fallback) {
        return preferences.getBoolean(name, fallback);
    }

    private void bool(String name, boolean value) {
        preferences.edit().putBoolean(name, value).apply();
        applySettings();
    }

    private void applySettings() {
        sounds.sound = setting("sound", true);
        sounds.voice = setting("voice", true);
    }

    private MaterialAlertDialogBuilder dialog() {
        return new MaterialAlertDialogBuilder(ui.context);
    }

    private void buildUi() {
        if (destroyed) return;
        ui = new NativeUi(this, setting("dark", false));
        board = null;
        match = null;
        pageScroll = null;

        Configuration configuration = getResources().getConfiguration();
        boolean wide = configuration.screenWidthDp >= 560
                && configuration.screenWidthDp > configuration.screenHeightDp;
        LinearLayout shell = wide ? ui.row() : ui.column();
        shell.setId(R.id.window_shell);
        shell.setBaselineAligned(false);
        shell.setBackgroundColor(fullscreen ? NativeUi.TABLE : ui.surface);
        ViewCompat.setOnApplyWindowInsetsListener(shell, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboard.bottom));
            return WindowInsetsCompat.CONSUMED;
        });

        LinearLayout content = ui.column();
        if (!fullscreen && wide) shell.addView(navigation(true), new LinearLayout.LayoutParams(ui.dp(80), -1));
        shell.addView(content, new LinearLayout.LayoutParams(wide ? 0 : -1, wide ? -1 : 0, 1f));
        if (!fullscreen && !wide) shell.addView(navigation(false), new LinearLayout.LayoutParams(-1, ui.dp(64)));
        switch (page) {
            case PLAY -> buildMatch(content, wide);
            case LIBRARY -> buildLibrary(content);
            case SETTINGS -> buildSettings(content);
            case SETUP -> buildSetup(content);
        }
        setContentView(shell);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), shell);
        controller.setAppearanceLightStatusBars(!fullscreen && !ui.dark);
        controller.setAppearanceLightNavigationBars(!fullscreen && !ui.dark);
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (fullscreen) controller.hide(WindowInsetsCompat.Type.systemBars());
        else controller.show(WindowInsetsCompat.Type.systemBars());
        ViewCompat.requestApplyInsets(shell);
    }

    private NavigationBarView navigation(boolean wide) {
        NavigationBarView navigation = wide ? new NavigationRailView(ui.context) : new BottomNavigationView(ui.context);
        navigation.setId(R.id.navigation_bar);
        navigation.setBackgroundColor(ui.container);
        navigation.setLabelVisibilityMode(NavigationBarView.LABEL_VISIBILITY_LABELED);
        navigation.getMenu().add(0, R.id.tab_play, 0, "对弈").setIcon(R.drawable.ic_board);
        navigation.getMenu().add(0, R.id.tab_library, 1, "棋谱").setIcon(R.drawable.ic_history);
        navigation.getMenu().add(0, R.id.tab_settings, 2, "设置").setIcon(R.drawable.ic_settings);
        navigation.setSelectedItemId(page == Page.LIBRARY ? R.id.tab_library
                : page == Page.SETTINGS ? R.id.tab_settings : R.id.tab_play);
        navigation.setOnItemSelectedListener(item -> {
            int id = item.getItemId();
            navigate(id == R.id.tab_library ? Page.LIBRARY : id == R.id.tab_settings ? Page.SETTINGS : Page.PLAY);
            return true;
        });
        navigation.setOnItemReselectedListener(item -> {
            if (page == Page.SETUP && item.getItemId() == R.id.tab_play) navigate(Page.PLAY);
        });
        return navigation;
    }

    private void navigate(Page destination) {
        if (page == destination) return;
        page = destination;
        fullscreen = false;
        buildUi();
    }

    private String gameName(GameState state) {
        return state.xq() ? "中国象棋" : "国际象棋";
    }

    private String modeName(GameState state) {
        return switch (state.mode) {
            case "local" -> "双人同屏";
            case "online" -> "好友联机";
            default -> "人机对弈";
        };
    }

    private void buildMatch(LinearLayout content, boolean wide) {
        match = new MatchView(ui, wide, fullscreen);
        board = match.board;
        board.onSelect = this::select;
        board.onMove = this::choose;
        actionState = new int[0];
        renderedReplay = Integer.MIN_VALUE;

        if (!fullscreen) {
            MaterialToolbar toolbar = ui.toolbar(wide ? "对弈" : "弈间");
            String gameLabel = gameName(game) + " · " + modeName(game);
            if (!wide) toolbar.setSubtitle(gameLabel);
            action(toolbar, R.id.new_game, "新对局", R.drawable.ic_add, this::setup);
            action(toolbar, R.id.full_screen, "全屏对弈", R.drawable.ic_fullscreen, this::toggleFullscreen);
            overflow(toolbar, "进入好友房间", this::joinDialog);
            overflow(toolbar, "面对面对坐", this::faceToFace);
            overflow(toolbar, "翻转棋盘", this::flipBoard);
            overflow(toolbar, "认输", this::resign);
            if (game.mode.equals("online")) {
                overflow(toolbar, "房间与语音", this::roomControls);
            }
            if (wide) {
                moveList = ui.column();
                match.configurePanel(toolbar, gameLabel, moveList);
            } else {
                moveList = null;
                toolbar.setMinimumHeight(ui.dp(64));
                content.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
            }
        } else {
            moveList = null;
            match.addExit(this::toggleFullscreen);
        }
        content.addView(match.root, new LinearLayout.LayoutParams(-1, 0, 1f));
        render();
    }

    private void action(MaterialToolbar toolbar, int id, String title, int icon, Runnable callback) {
        android.graphics.drawable.Drawable drawable = ui.context.getDrawable(icon).mutate();
        drawable.setTint(ui.onSurface);
        toolbar.getMenu().add(0, id, 0, title).setIcon(drawable)
                .setShowAsActionFlags(MenuItem.SHOW_AS_ACTION_ALWAYS)
                .setOnMenuItemClickListener(item -> { callback.run(); return true; });
    }

    private void overflow(MaterialToolbar toolbar, String title, Runnable callback) {
        toolbar.getMenu().add(title).setOnMenuItemClickListener(item -> { callback.run(); return true; });
    }

    private String sideName(boolean white) {
        return white ? (game.xq() ? "红方" : "白方") : "黑方";
    }

    private String playerName(boolean white) {
        if (game.mode.equals("local")) return sideName(white);
        String player = white == game.ownWhite() ? "你" : game.mode.equals("ai")
                ? LEVELS[game.level - 1] + " AI" : "好友";
        return sideName(white) + "   " + player;
    }

    private int shownPly() {
        return replay < 0 ? game.moves.size() : replay;
    }

    private void flipBoard() {
        if (board == null) return;
        manualFlip = !board.flipped;
        render();
    }

    private void render() {
        if (destroyed || board == null) return;
        int ply = shownPly();
        Rules position = game.rules(ply);
        boolean local = game.mode.equals("local");
        board.disabled = replay >= 0 || game.result() != null
                || (!local && position.white != game.ownWhite())
                || (game.mode.equals("online") && (!roomConnected || !peerOnline || pending != null));
        board.face = local && setting("face", false);
        board.hints = setting("hints", true);
        board.animations = setting("animation", true);
        boolean autoFlip = local && setting("autoFlip", false) && !board.face;
        board.flipped = manualFlip != null ? manualFlip : autoFlip ? !position.white : !local && !game.ownWhite();
        board.show(game, ply);
        renderSide();
    }

    private void renderSide() {
        if (destroyed || match == null) return;
        boolean blackAtBottom = board.flipped;
        boolean whiteTurn = board.position.white;
        String result = game.result();
        boolean online = game.mode.equals("online");
        String detail = replay >= 0 ? "回放 · 第 " + replay + " 手" : result != null ? result
                : !engineStatus.isEmpty() ? engineStatus
                : online && !peerOnline ? roomStatus : sideName(whiteTurn) + "走棋";
        boolean activeTop = replay < 0 && result == null && whiteTurn == blackAtBottom;
        boolean activeBottom = replay < 0 && result == null && whiteTurn != blackAtBottom;
        String top = playerName(blackAtBottom);
        String bottom = playerName(!blackAtBottom);
        if (!match.wide) {
            if (activeTop && !(online && !peerOnline)) top += "  ·  " + (detail.endsWith("方走棋") ? "走棋" : detail);
            else bottom += "  ·  " + (detail.endsWith("方走棋") ? "走棋" : detail);
        }
        match.players(top, bottom, activeTop, activeBottom, board.face);
        if (match.panel != null) {
            match.state.setText(detail);
            match.room.setVisibility(online ? View.VISIBLE : View.GONE);
            if (online) {
                String code = room.code();
                match.room.setText((code.isEmpty() ? "房间连接中" : "房间 " + code) + "\n" + voiceStatus);
            }
            renderMoves();
        }
        if (!fullscreen) renderActions();
    }

    private void renderActions() {
        int count = game.moves.size();
        boolean online = game.mode.equals("online"), ai = game.mode.equals("ai");
        int[] current = {replay < 0 ? -1 : replay, count, online ? 1 : 0, ai ? 1 : 0,
                voice.microphone() ? 1 : 0};
        if (Arrays.equals(current, actionState)) return;
        actionState = current;
        LinearLayout actions = match.actions;
        actions.removeAllViews();
        int tint = match.wide ? ui.primary : NativeUi.TABLE_ACCENT;
        if (replay >= 0) {
            addMatchAction(R.drawable.ic_first, "回到第一手", tint, replay > 0, () -> review(0));
            addMatchAction(R.drawable.ic_previous, "上一手", tint, replay > 0, () -> review(replay - 1));
            addMatchAction(R.drawable.ic_forward, "下一手", tint, replay < count, () -> review(replay + 1));
            addMatchAction(R.drawable.ic_board, "返回对局", tint, true, this::resumeMatch);
        } else {
            addMatchAction(R.drawable.ic_undo, "悔棋", tint, count > 0, this::undo);
            addMatchAction(R.drawable.ic_replay, "重播上一步", tint, count > 0, () -> {
                board.animations = true;
                board.replay(game, shownPly());
            });
            addMatchAction(R.drawable.ic_moves, "走棋记录", tint, true, this::showMoves);
            if (online) {
                boolean enabled = voice.microphone();
                addMatchAction(enabled ? R.drawable.ic_mic : R.drawable.ic_mic_off,
                        enabled ? "关闭麦克风" : "开启麦克风", tint, true, this::microphone);
                if (!match.wide) addMatchAction(R.drawable.ic_share, "邀请好友", tint, true, this::invite);
            } else if (ai) {
                addMatchAction(R.drawable.ic_hint, "提示走法", tint, true, () -> scheduleAi(true));
            } else {
                addMatchAction(R.drawable.ic_flip, "翻转棋盘", tint, true, this::flipBoard);
            }
        }
    }

    private void addMatchAction(int icon, String label, int tint, boolean enabled, Runnable callback) {
        View button = ui.icon(icon, label, tint, callback);
        button.setEnabled(enabled);
        button.setAlpha(enabled ? 1f : .38f);
        match.actions.addView(button, new LinearLayout.LayoutParams(0, ui.dp(48), 1f));
    }

    private boolean updateNotation() {
        String key = game.id + "|" + game.moves.hashCode();
        if (notationKey.equals(key)) return false;
        notationKey = key;
        lastNotation = game.notations();
        return true;
    }

    private void renderMoves() {
        if (!updateNotation() && renderedReplay == replay) return;
        renderedReplay = replay;
        moveList.removeAllViews();
        TextView heading = ui.text("走棋记录", 15, true);
        heading.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), 0);
        moveList.addView(heading, new LinearLayout.LayoutParams(-1, ui.dp(40)));
        if (lastNotation.isEmpty()) {
            TextView empty = ui.text("尚未落子", 13, false);
            empty.setTextColor(ui.muted);
            empty.setPadding(ui.dp(8), 0, 0, 0);
            moveList.addView(empty, new LinearLayout.LayoutParams(-1, ui.dp(32)));
            return;
        }
        int end = lastNotation.size();
        for (int i = Math.max(0, end - 10); i < end; i++) {
            final int ply = i + 1;
            TextView item = ui.text(moveLabel(i), 14, ply == shownPly());
            item.setPadding(ui.dp(8), ui.dp(7), ui.dp(8), ui.dp(7));
            item.setMinHeight(ui.dp(40));
            ui.clickable(item, ply == shownPly(), () -> review(ply));
            moveList.addView(item, new LinearLayout.LayoutParams(-1, -2));
        }
    }

    private String moveLabel(int index) {
        return (index / 2 + 1) + ".  " + sideName(index % 2 == 0) + "   " + lastNotation.get(index);
    }

    private void showMoves() {
        updateNotation();
        if (lastNotation.isEmpty()) {
            notice("还没有走棋记录");
            return;
        }
        String[] steps = new String[lastNotation.size()];
        for (int i = 0; i < steps.length; i++) steps[i] = moveLabel(i);
        var moves = dialog().setTitle("走棋记录").setSingleChoiceItems(steps, shownPly() - 1, (d, i) -> {
            d.dismiss();
            review(i + 1);
        }).setNegativeButton("关闭", null);
        if (replay >= 0) moves.setPositiveButton("返回对局", (d, i) -> resumeMatch());
        moves.show();
    }

    private void review(int ply) {
        cancelAi();
        replay = ply;
        board.selected = -1;
        render();
    }

    private void resumeMatch() {
        replay = -1;
        render();
        scheduleAi(false);
    }
    private void select(int square){Rules r=game.rules();char piece=r.board[square];if(piece==0||Rules.side(piece)!=r.white)return;if(!game.mode.equals("local")&&Rules.side(piece)!=game.ownWhite())return;board.selected=board.selected==square?-1:square;sounds.event(game.xq(),board.selected<0?"cancel_select":"select",r.white);board.invalidate();board.announceForAccessibility(r.label(piece)+" "+r.coord(square));}
    private void choose(int from,int to){Rules r=game.rules();List<Rules.Move> choices=new ArrayList<>();for(Rules.Move m:r.legal())if(m.from()==from&&m.to()==to)choices.add(m);if(choices.isEmpty()){sounds.event(game.xq(),"illegal",r.white);notice("这步棋不能走");board.selected=-1;board.invalidate();return;}if(choices.size()>1){String[] names={"后","车","象","马"};dialog().setTitle("兵升变为…").setItems(names,(d,index)->play(r.uci(choices.get(index)))).show();}else play(r.uci(choices.get(0)));}
    private void play(String uci){if(game.mode.equals("online")){room.move(game,uci);board.selected=-1;return;}GameState before=game.copy();game.move(uci);save();render();sounds.transition(before,game);scheduleAi(false);}
    private void save(){preferences.edit().putString("current",game.id).apply();GameState snapshot=game.copy();io.execute(()->{try{store.save(snapshot);}catch(Exception e){main.post(()->notice("棋谱保存失败，请导出备份"));}});}
    private void cancelAi(){aiGeneration++;if(aiJob!=null)aiJob.cancel(true);aiJob=null;engine.stop();engineStatus="";}
    private void scheduleAi(boolean hint){if(replay>=0||!game.mode.equals("ai")||game.result()!=null)return;if(hint&&game.rules().white!=game.ownWhite())return;if(!hint&&game.rules().white==game.ownWhite())return;cancelAi();int gen=aiGeneration;GameState before=game.copy();long start=SystemClock.elapsedRealtime();String delay=preferences.getString("aiDelay","random");long millis=hint||delay.equals("none")?0:delay.equals("random")?(2+new Random().nextInt(4))*1000L:Long.parseLong(delay)*1000;engineStatus=hint?"正在寻找好棋…":"AI 正在思考…";renderSide();aiJob=aiExecutor.submit(()->{try{String uci=engine.search(this,before,hint,s->{});long remaining=start+millis-SystemClock.elapsedRealtime();if(remaining>0){main.post(()->{if(gen==aiGeneration){engineStatus="AI 正在准备落子…";renderSide();}});Thread.sleep(remaining);}main.post(()->{if(destroyed||gen!=aiGeneration||!game.id.equals(before.id)||!game.rules().fen().equals(before.rules().fen()))return;engineStatus="";if(hint&&board==null)return;if(hint){Rules rules=game.rules();for(Rules.Move m:rules.legal())if(rules.uci(m).equals(uci)){board.selected=m.from();board.hintMove=m;board.invalidate();notice("建议："+rules.notation(m));break;}renderSide();}else{GameState old=game.copy();game.move(uci);save();render();sounds.transition(old,game);}});}catch(Exception e){main.post(()->{if(!destroyed&&gen==aiGeneration){engineStatus="AI 暂未就绪";renderSide();notice("AI："+e.getMessage()+"，可在菜单重试");}});}});}
    private MaterialToolbar pageToolbar(LinearLayout content, String title, boolean back) {
        MaterialToolbar toolbar = ui.toolbar(title);
        if (back) {
            toolbar.setNavigationIcon(R.drawable.ic_back);
            toolbar.setNavigationContentDescription("返回棋桌");
            toolbar.setNavigationOnClickListener(v -> navigate(Page.PLAY));
        }
        content.addView(toolbar, new LinearLayout.LayoutParams(-1, ui.dp(56)));
        content.addView(ui.divider());
        return toolbar;
    }

    private LinearLayout pageBody(LinearLayout content) {
        pageScroll = new ScrollView(ui.context);
        pageScroll.setFillViewport(true);
        content.addView(pageScroll, new LinearLayout.LayoutParams(-1, 0, 1f));
        FrameLayout wrapper = new FrameLayout(ui.context);
        pageScroll.addView(wrapper, new ScrollView.LayoutParams(-1, -2));
        LinearLayout body = ui.column();
        body.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(20));
        int width = getResources().getConfiguration().screenWidthDp >= 820 ? ui.dp(680) : -1;
        wrapper.addView(body, new FrameLayout.LayoutParams(width, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL));
        return body;
    }

    private void section(LinearLayout body, String label) {
        TextView heading = ui.text(label, 15, true);
        heading.setTextColor(ui.primary);
        heading.setPadding(ui.dp(12), ui.dp(15), ui.dp(12), ui.dp(7));
        ViewCompat.setAccessibilityHeading(heading, true);
        body.addView(heading, new LinearLayout.LayoutParams(-1, -2));
    }

    private void entry(LinearLayout body, String title, String summary, Runnable click) {
        LinearLayout description = ui.column();
        description.setGravity(Gravity.CENTER_VERTICAL);
        description.setPadding(ui.dp(12), ui.dp(8), ui.dp(12), ui.dp(8));
        description.setMinimumHeight(ui.dp(summary == null ? 52 : 62));
        description.addView(ui.text(title, 16, false), new LinearLayout.LayoutParams(-1, -2));
        if (summary != null) {
            TextView secondary = ui.text(summary, 13, false);
            secondary.setTextColor(ui.muted);
            description.addView(secondary, new LinearLayout.LayoutParams(-1, -2));
        }
        ui.clickable(description, false, click);
        body.addView(description, new LinearLayout.LayoutParams(-1, -2));
    }

    private void choice(LinearLayout body, String title, String[] values, int selected,
                        java.util.function.IntConsumer changed) {
        entry(body, title, values[selected], () -> dialog().setTitle(title)
                .setSingleChoiceItems(values, selected, (d, i) -> {
                    d.dismiss();
                    changed.accept(i);
                    int offset = pageScroll == null ? 0 : pageScroll.getScrollY();
                    buildUi();
                    if (pageScroll != null) pageScroll.post(() -> {
                        if (pageScroll != null) pageScroll.scrollTo(0, offset);
                    });
                }).setNegativeButton("取消", null).show());
    }

    private void segmented(LinearLayout body, String[] labels, int selected, java.util.function.IntConsumer changed) {
        MaterialButtonToggleGroup group = new MaterialButtonToggleGroup(ui.context);
        group.setSingleSelection(true);
        group.setSelectionRequired(true);
        int[] ids = new int[labels.length];
        for (int i = 0; i < labels.length; i++) {
            MaterialButton button = new MaterialButton(ui.context, null,
                    com.google.android.material.R.attr.materialButtonOutlinedStyle);
            ids[i] = View.generateViewId();
            button.setId(ids[i]);
            button.setText(labels[i]);
            button.setSingleLine(false);
            button.setMinWidth(0);
            button.setMinHeight(ui.dp(52));
            button.setPadding(ui.dp(5), 0, ui.dp(5), 0);
            group.addView(button, new LinearLayout.LayoutParams(0, -2, 1f));
        }
        group.check(ids[selected]);
        group.addOnButtonCheckedListener((view, id, checked) -> {
            if (!checked) return;
            for (int i = 0; i < ids.length; i++) if (ids[i] == id) changed.accept(i);
        });
        body.addView(group, new LinearLayout.LayoutParams(-1, -2));
    }

    private void setup() {
        setupKind = game.xq() ? 0 : 1;
        setupMode = game.mode.equals("local") ? 1 : game.mode.equals("online") ? 2 : 0;
        setupLevel = game.level - 1;
        setupPlayer = game.ownWhite() ? 0 : 1;
        navigate(Page.SETUP);
    }

    private void buildSetup(LinearLayout content) {
        pageToolbar(content, "新对局", true);
        LinearLayout body = pageBody(content);
        section(body, "棋种");
        segmented(body, new String[]{"中国象棋", "国际象棋"}, setupKind, i -> {
            setupKind = i;
            buildUi();
        });
        section(body, "对战方式");
        segmented(body, new String[]{"人机对弈", "双人同屏", "好友联机"}, setupMode, i -> {
            setupMode = i;
            buildUi();
        });
        if (setupMode == 0) {
            section(body, "人机设置");
            choice(body, "AI 难度", LEVELS, setupLevel, i -> setupLevel = i);
        }
        if (setupMode != 1) {
            choice(body, "我方执子", new String[]{setupKind == 0 ? "红方先手" : "白方先手",
                    "黑方后手", "随机执子"}, setupPlayer, i -> setupPlayer = i);
        }
        MaterialButton start = ui.filled(setupMode == 2 ? "创建好友房间" : "开始对弈", R.drawable.ic_board, () -> {
            boolean white = setupPlayer == 0 || setupPlayer == 2 && new Random().nextBoolean();
            startMatch(GameState.create(setupKind == 0, new String[]{"ai", "local", "online"}[setupMode],
                    setupLevel + 1, white));
        });
        LinearLayout.LayoutParams mainAction = new LinearLayout.LayoutParams(-1, -2);
        mainAction.topMargin = ui.dp(24);
        body.addView(start, mainAction);
        if (setupMode == 2) entry(body, "用房间码或邀请链接加入", null, this::joinDialog);
    }

    private void startMatch(GameState next) {
        cancelAi();
        voice.close();
        room.close();
        roomConnected = peerOnline = false;
        pending = null;
        roomStatus = "正在进入房间…";
        game = next;
        manualFlip = null;
        replay = -1;
        page = Page.PLAY;
        save();
        buildUi();
        sounds.event(game.xq(), "game_start", game.ownWhite());
        if (game.mode.equals("online")) room.create(game);
        else scheduleAi(false);
    }

    private void faceToFace() {
        if (game.mode.equals("local")) {
            bool("face", !setting("face", false));
            bool("autoFlip", false);
            manualFlip = null;
            render();
            return;
        }
        dialog().setTitle("开始面对面对弈？")
                .setMessage("这盘棋会保存在本机棋谱。两位棋手坐在设备两侧，上方棋子会转向对面的棋手。")
                .setNegativeButton("取消", null)
                .setPositiveButton("开始面对面", (d, w) -> {
                    save();
                    bool("face", true);
                    bool("autoFlip", false);
                    startMatch(GameState.create(game.xq(), "local", game.level, true));
                }).show();
    }

    private void toggleFullscreen() {
        fullscreen = !fullscreen;
        buildUi();
    }
    private void undo(){if(game.moves.isEmpty())return;if(game.mode.equals("online")){request("undo");return;}cancelAi();int count=game.mode.equals("ai")&&game.rules().white==game.ownWhite()?2:1;for(int i=0;i<count&&!game.moves.isEmpty();i++)game.moves.remove(game.moves.size()-1);game.outcome=null;replay=-1;save();render();sounds.event(game.xq(),"undo",game.ownWhite());scheduleAi(false);}
    private void resign(){if(game.result()!=null)return;dialog().setTitle("确认认输？").setNegativeButton("继续下棋",null).setPositiveButton("认输",(d,w)->{cancelAi();if(game.mode.equals("online"))room.send(room.command(game,"resign"));else{boolean loser=game.mode.equals("local")?game.rules().white:game.ownWhite();game.outcome=GameState.obj("winner",loser?"b":"w","reason","认输");save();render();sounds.event(game.xq(),"resign",loser);}}).show();}
    private void buildSettings(LinearLayout content) {
        pageToolbar(content, "设置", false);
        LinearLayout body = pageBody(content);
        section(body, "对弈");
        String[] delayValues = {"random", "2", "3", "5", "none"};
        int delay = Math.max(0, Arrays.asList(delayValues).indexOf(preferences.getString("aiDelay", "random")));
        choice(body, "AI 出棋延迟", new String[]{"随机 2–5 秒", "固定 2 秒", "固定 3 秒", "固定 5 秒", "立即出棋"},
                delay, i -> {
                    preferences.edit().putString("aiDelay", delayValues[i]).apply();
                    scheduleAi(false);
                });
        switchSetting(body, "合法落点提示", "hints", true);
        switchSetting(body, "走棋滑动与落子特效", "animation", true);
        switchSetting(body, "面对面对坐", "face", false);
        switchSetting(body, "每轮翻转棋盘", "autoFlip", false);
        if (game.mode.equals("ai")) entry(body, "重试本地 AI", null, () -> scheduleAi(false));

        section(body, "音效");
        switchSetting(body, "棋子拟音", "sound", true);
        switchSetting(body, "趣味中文喊话", "voice", true);
        entry(body, "音效试听", "试听当前棋种的主音效和备用音效", this::audioSamples);

        section(body, "外观与版本");
        switchSetting(body, "深色模式", "dark", false);
        entry(body, "检查 APK 更新", "当前版本 " + BuildConfig.VERSION_NAME, updates::check);
        entry(body, "关于弈间", "应用信息与开源许可", this::about);
    }

    private void switchSetting(LinearLayout body, String title, String key, boolean fallback) {
        MaterialSwitch control = new MaterialSwitch(ui.context);
        control.setText(title);
        control.setTextSize(16);
        control.setMinHeight(ui.dp(52));
        control.setPadding(ui.dp(12), ui.dp(7), ui.dp(12), ui.dp(7));
        control.setChecked(setting(key, fallback));
        control.setOnCheckedChangeListener((button, checked) -> {
            bool(key, checked);
            if (checked && key.equals("face")) bool("autoFlip", false);
            if (checked && key.equals("autoFlip")) bool("face", false);
            if (key.equals("face") || key.equals("autoFlip")) manualFlip = null;
            if (key.equals("dark") || key.equals("face") || key.equals("autoFlip")) {
                int offset = pageScroll.getScrollY();
                buildUi();
                ScrollView updated = pageScroll;
                updated.post(() -> updated.scrollTo(0, offset));
            }
        });
        body.addView(control, new LinearLayout.LayoutParams(-1, -2));
    }

    private void audioSamples() {
        JSONObject entries = sounds.entries(game.xq());
        if (entries == null || entries.length() == 0) return;
        List<String> ids = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        Iterator<String> keys = entries.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            JSONObject entry = entries.optJSONObject(key);
            if (entry == null) continue;
            ids.add(key);
            labels.add(entry.optString("name"));
        }
        var samples = dialog().setTitle("音效试听").setSingleChoiceItems(labels.toArray(new String[0]), -1,
                (d, i) -> notice(sounds.event(game.xq(), ids.get(i), true)))
                .setNeutralButton("再试听", null).setNegativeButton("完成", null).create();
        samples.setOnShowListener(d -> samples.getButton(DialogInterface.BUTTON_NEUTRAL).setOnClickListener(v -> {
            int index = samples.getListView().getCheckedItemPosition();
            if (index >= 0) notice(sounds.event(game.xq(), ids.get(index), true));
        }));
        samples.show();
    }

    private void buildLibrary(LinearLayout content) {
        MaterialToolbar toolbar = pageToolbar(content, "棋谱", false);
        action(toolbar, View.generateViewId(), "导入 JSON / PGN", R.drawable.ic_download, this::importGame);
        overflow(toolbar, "导出当前棋谱 JSON", () -> export(false));
        if (!game.xq()) overflow(toolbar, "导出当前对局 PGN", () -> export(true));
        LinearLayout body = pageBody(content);
        section(body, "本机棋谱");
        List<GameState> games = store.list();
        if (games.isEmpty()) {
            TextView empty = ui.text("完成走棋或导入棋谱后，记录会出现在这里。", 15, false);
            empty.setTextColor(ui.muted);
            empty.setPadding(ui.dp(12), ui.dp(18), ui.dp(12), ui.dp(12));
            body.addView(empty);
            return;
        }
        java.text.SimpleDateFormat date = new java.text.SimpleDateFormat("MM 月 dd 日  HH:mm", Locale.CHINA);
        for (GameState item : games) {
            entry(body, gameName(item) + " · " + modeName(item),
                    item.moves.size() + " 手  ·  " + date.format(new Date(item.updatedAt)), () -> openRecord(item));
        }
    }

    private void openRecord(GameState item) {
        if (game.mode.equals("online") && roomConnected) {
            notice("请先离开当前好友房间");
            return;
        }
        cancelAi();
        room.close();
        voice.close();
        game = item.copy();
        if (game.mode.equals("online")) game.mode = "local";
        manualFlip = null;
        replay = game.moves.size();
        page = Page.PLAY;
        buildUi();
    }

    private void joinDialog() {
        TextInputLayout container = new TextInputLayout(ui.context);
        container.setHint("六位房间码或完整邀请链接");
        TextInputEditText input = new TextInputEditText(container.getContext());
        input.setSingleLine(true);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT
                | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        container.setBoxBackgroundMode(TextInputLayout.BOX_BACKGROUND_OUTLINE);
        container.addView(input);
        LinearLayout field = ui.column();
        field.setPadding(ui.dp(24), ui.dp(8), ui.dp(24), ui.dp(8));
        field.addView(container, new LinearLayout.LayoutParams(-1, -2));
        var join = dialog().setTitle("进入好友房间").setView(field).setNegativeButton("取消", null)
                .setNeutralButton("创建新房间", (d, which) ->
                        startMatch(GameState.create(game.xq(), "online", game.level, game.ownWhite())))
                .setPositiveButton("加入", null).create();
        join.setOnShowListener(d -> join.getButton(DialogInterface.BUTTON_POSITIVE).setOnClickListener(v -> {
            try {
                String code = RoomClient.parseCode(String.valueOf(input.getText()));
                join.dismiss();
                joinRoom(code);
            } catch (IllegalArgumentException invalid) {
                container.setError(invalid.getMessage());
            }
        }));
        join.show();
    }

    private void joinRoom(String code) {
        cancelAi();
        voice.close();
        replay = -1;
        navigate(Page.PLAY);
        room.join(code);
    }

    private void roomControls() {
        String caption = room.code().isEmpty() ? "好友房间" : "房间 " + room.code();
        String[] choices = {"邀请好友", voice.microphone() ? "关闭麦克风" : "开启麦克风",
                "重连语音", "提议和棋", "重新开局", "离开房间"};
        List<Runnable> actions = Arrays.asList(this::invite, this::microphone, voice::retry,
                () -> request("draw"), () -> request("restart"), this::leave);
        dialog().setTitle(caption).setItems(choices, (d, index) -> actions.get(index).run())
                .setNegativeButton("关闭", null).show();
    }
    private void invite(){if(room.code().isEmpty()){notice("请先创建房间");return;}String link=RoomClient.BASE+"/?room="+room.code();((android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("弈间邀请链接",link));dialog().setTitle("邀请好友 · "+room.code()).setMessage(link+"\n\n链接已复制，手机、平板和网页都能进入同一房间。").setNegativeButton("完成",null).setPositiveButton("分享",(d,w)->startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,"一起下棋："+link),"发送邀请链接"))).show();}
    private void request(String action){if(!roomConnected||!peerOnline){notice("请等待好友入座");return;}if(pending!=null){notice("已有一项协商等待回应");return;}room.request(game,action);if(action.equals("draw"))sounds.event(game.xq(),"offer_draw",game.ownWhite());}
    private void leave(){dialog().setTitle("离开好友房间？").setMessage("麦克风会关闭，棋谱保留在本机。").setNegativeButton("取消",null).setPositiveButton("离开",(d,w)->{voice.close();room.forgetLast();roomConnected=peerOnline=false;pending=null;game=GameState.create(game.xq(),"ai",game.level,true);manualFlip=null;replay=-1;page=Page.PLAY;save();buildUi();}).show();}
    private void microphone(){if(voice.microphone()){voice.disableMicrophone();renderSide();return;}if(!peerOnline||!roomConnected){notice("好友进入后才能开启麦克风");return;}if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},42);else voice.enableMicrophone();}
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){super.onRequestPermissionsResult(code,permissions,results);if(code==42){if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED&&peerOnline&&roomConnected)voice.enableMicrophone();else notice("麦克风未开启，可稍后在系统权限设置中允许");}}
    @Override public void snapshot(JSONObject data){try{GameState old=game.copy();GameState incoming=GameState.parse(data.getJSONObject("session"));boolean rebuild=!game.kind.equals(incoming.kind)||!game.mode.equals("online");game=incoming;role=data.getString("role");peerOnline=data.getBoolean("peerOnline");pending=data.optJSONObject("pending");roomConnected=true;roomStatus=peerOnline?"好友已入座":"等待好友入座";if(peerOnline)voice.start(role.equals("host"));else voice.close();if(rebuild){manualFlip=null;replay=-1;buildUi();}else {if(replay>game.moves.size())replay=game.moves.size();render();}save();sounds.transition(old,game);if(pending!=null&&!pending.optString("by").equals(role)&&!pending.optString("token").equals(pendingToken)){pendingToken=pending.optString("token");String token=pendingToken,action=pending.optString("action"),label=action.equals("undo")?"悔棋":action.equals("draw")?"和棋":"重新开局";dialog().setTitle("好友请求"+label).setMessage("是否同意？").setCancelable(false).setNegativeButton("拒绝",(d,w)->room.reply(game,token,false)).setPositiveButton("同意",(d,w)->room.reply(game,token,true)).show();}}catch(Exception e){notice("房间数据未通过校验："+e.getMessage());}}
    @Override public void signal(JSONObject signal){voice.receive(signal);}@Override public void status(String message,boolean connected){roomConnected=connected;roomStatus=message;if(!connected){peerOnline=false;voice.close();}render();notice(message);}
    private void export(boolean pgn){if(pgn){StringBuilder content=new StringBuilder("[Event \"弈间原生对弈\"]\n[SetUp \"1\"]\n[FEN \""+game.initialFen+"\"]\n\n");List<String> notations=game.notations();for(int i=0;i<notations.size();i++){if(i%2==0)content.append(i/2+1).append(". ");content.append(notations.get(i)).append(' ');}content.append('*');exportText=content.toString();}else exportText=game.json().toString();startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(pgn?"application/x-chess-pgn":"application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"弈间-"+game.id.substring(0,8)+(pgn?".pgn":".json")),101);}
    private void importGame(){if(game.mode.equals("online")){notice("请先离开房间");return;}startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),102);}
    @Override public void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(result!=RESULT_OK||data==null||data.getData()==null)return;try{Uri uri=data.getData();if(request==101){try(OutputStream out=getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException("无法写入文件");out.write(exportText.getBytes(StandardCharsets.UTF_8));}notice("棋谱已导出");}else if(request==102){String content;try(InputStream in=getContentResolver().openInputStream(uri)){if(in==null)throw new IOException("无法读取棋谱");content=new String(Store.read(in,300000),StandardCharsets.UTF_8);}GameState imported=content.trim().startsWith("{")?GameState.parse(new JSONObject(content)):readPgn(content);cancelAi();imported.id=UUID.randomUUID().toString();imported.mode="local";game=imported;manualFlip=null;replay=-1;page=Page.PLAY;save();buildUi();notice("棋谱已导入为双人同屏对局");}}catch(Exception e){notice("棋谱操作失败："+e.getMessage());}}
    private GameState readPgn(String content){GameState state=GameState.create(false,"local",1,true);Matcher fen=Pattern.compile("\\[FEN\\s+\"([^\"]+)\"\\]").matcher(content);if(fen.find())state.initialFen=fen.group(1);String body=content.replaceAll("\\[[^\\]]*\\]","").replaceAll("(?s)\\{.*?}","").replaceAll(";[^\\n]*","");while(body.matches("(?s).*\\([^()]*\\).*"))body=body.replaceAll("\\([^()]*\\)","");for(String word:body.split("\\s+")){String san=word.replaceFirst("^\\d+\\.(\\.\\.)?","").replaceAll("[!?]+$","");if(san.isEmpty()||san.matches("1-0|0-1|1/2-1/2|\\*|\\$\\d+"))continue;san=san.replace('0','O');Rules r=state.rules();String uci=null;for(Rules.Move move:r.legal())if(r.san(move).replaceAll("[+#]$","").equals(san.replaceAll("[+#]$",""))){uci=r.uci(move);break;}if(uci==null)throw new IllegalArgumentException("无法识别 PGN 走法："+san);state.move(uci);}return state;}
    private void about(){dialog().setTitle("弈间 "+BuildConfig.VERSION_NAME+" · 原生 Android").setMessage("原生 Canvas 棋盘、Android 触摸交互、原生 ELF 本地 AI、原生 WebRTC 语音。所有音效随应用提供，可离线下棋。\n\nGPL-3.0-or-later；Fairy-Stockfish 与应用源代码在 GitHub。语音仅在你手动授权后开启，离开或切到后台会关闭麦克风。严格 NAT 网络下语音可能需要换网，走棋不受影响。").setNegativeButton("关闭",null).setNeutralButton("源代码",(d,w)->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/wxz52155/xq")))).setPositiveButton("开源许可",(d,w)->{try(var in=getAssets().open("licenses/GPL-3.0.txt")){TextView license=ui.text(new String(Store.read(in,100000),StandardCharsets.UTF_8),11,false);license.setPadding(ui.dp(16),ui.dp(12),ui.dp(16),ui.dp(12));ScrollView scroll=new ScrollView(this);scroll.addView(license);dialog().setTitle("GPL-3.0").setView(scroll).setPositiveButton("关闭",null).show();}catch(Exception e){notice(e.getMessage());}}).show();}
    private void handleIntent(Intent intent){if(intent!=null&&intent.getData()!=null){try{String code=RoomClient.parseCode(intent.getData().toString());dialog().setTitle("进入好友房间 "+code+"？").setNegativeButton("取消",null).setPositiveButton("进入",(d,w)->joinRoom(code)).show();}catch(Exception ignored){}}}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);handleIntent(intent);}
    @Override public void onConfigurationChanged(Configuration configuration){super.onConfigurationChanged(configuration);buildUi();}
    @Override protected void onPause(){super.onPause();if(updates!=null)updates.paused();voice.disableMicrophone();sounds.stop();}
    @Override protected void onResume(){super.onResume();if(updates!=null)updates.resumed();}
    @Override public void onBackPressed(){if(fullscreen)toggleFullscreen();else if(page!=Page.PLAY)navigate(Page.PLAY);else if(replay>=0)resumeMatch();else super.onBackPressed();}
    @Override protected void onDestroy(){destroyed=true;cancelAi();voice.dispose();room.close();sounds.stop();updates.close();aiExecutor.shutdownNow();io.shutdown();super.onDestroy();}
    private void notice(String message){if(!destroyed&&message!=null&&!message.isEmpty())Toast.makeText(this,message,Toast.LENGTH_SHORT).show();}
}
