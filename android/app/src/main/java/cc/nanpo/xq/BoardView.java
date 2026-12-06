package cc.nanpo.xq;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/** Draws both games directly on Android's Canvas and maps touches to their logical squares. */
public final class BoardView extends View {
    private static final int FRAME_DEPTH = 10;
    private static final int JADE = 0xff2c644e;
    private static final int COPPER = 0xffa54130;
    private static final Typeface PIECE_TYPE = Typeface.create("serif", Typeface.BOLD);
    private static final String CHESS_SYMBOLS = "♚♛♜♝♞♟";

    Rules position = new Rules(true, Rules.XIANGQI);
    boolean flipped, face, disabled;
    boolean hints = true, animations = true;
    int selected = -1;
    Rules.Move hintMove;
    BiConsumer<Integer, Integer> onMove = (from, to) -> {};
    Consumer<Integer> onSelect = square -> {};

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float inset;
    private final int touchSlop;
    private float scale = 1f, originX, originY;
    private int down = -1;
    private float downX, downY, fingerX, fingerY;
    private boolean dragging;
    private String currentGame = "", currentFen = "";
    private int currentPly = -1;

    private Rules.Move lastMove, moving;
    private Rules movingBefore;
    private ValueAnimator animator;
    private float progress = 1;

    public BoardView(Context context) {
        super(context);
        inset = 6f * getResources().getDisplayMetrics().density;
        touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
        setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        setFocusable(true);
        setClickable(true);
        setContentDescription("棋盘，点选或拖动棋子走棋");
    }

    void show(GameState game, int ply) {
        Rules next = game.rules(ply);
        String fen = next.fen();
        if (game.id.equals(currentGame) && ply == currentPly && fen.equals(currentFen)) {
            position = next;
            invalidate();
            return;
        }
        if (animator != null) animator.cancel();
        Rules before = ply > 0 ? game.rules(ply - 1) : null;
        boolean forward = before != null && currentGame.equals(game.id)
                && ply == currentPly + 1 && before.fen().equals(currentFen);
        position = next;
        currentGame = game.id;
        currentFen = fen;
        currentPly = ply;
        calculateGeometry();
        clearGesture();
        selected = -1;
        hintMove = null;
        lastMove = before == null ? null : parseMove(before, game.moves.get(ply - 1));
        if (forward && lastMove != null) animate(before, lastMove);
        setContentDescription((next.xq ? "中国象棋" : "国际象棋") + "棋盘，轮到"
                + (next.white ? (next.xq ? "红方" : "白方") : "黑方") + "走棋");
        invalidate();
    }

    private Rules.Move parseMove(Rules rules, String uci) {
        for (Rules.Move move : rules.legal()) {
            if (rules.uci(move).equals(uci)) return move;
        }
        return null;
    }

    void replay(GameState game, int ply) {
        if (ply == 0) return;
        Rules before = game.rules(ply - 1);
        Rules.Move move = parseMove(before, game.moves.get(ply - 1));
        if (move != null) animate(before, move);
    }

    private void animate(Rules before, Rules.Move move) {
        if (animator != null) animator.cancel();
        if (!animations || !ValueAnimator.areAnimatorsEnabled()) return;
        movingBefore = before;
        moving = move;
        progress = 0;
        animator = ValueAnimator.ofFloat(0, 1);
        animator.setDuration(810);
        animator.setInterpolator(new DecelerateInterpolator(1.3f));
        animator.addUpdateListener(value -> {
            progress = (float) value.getAnimatedValue();
            invalidate();
        });
        animator.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator ended) {
                moving = null;
                progress = 1;
                invalidate();
            }
        });
        animator.start();
    }

    private float boardWidth() { return position.xq ? 470 : 480; }
    private float boardHeight() { return position.xq ? 520 : 480; }

    private void calculateGeometry() {
        float width = boardWidth(), height = boardHeight();
        scale = Math.max(.01f, Math.min((getWidth() - inset * 2f) / (width + 2 * FRAME_DEPTH),
                (getHeight() - inset * 2f) / (height + 2 * FRAME_DEPTH)));
        originX = (getWidth() - width * scale) / 2f;
        originY = (getHeight() - height * scale) / 2f;
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        calculateGeometry();
    }

    RectF boardBounds() {
        return new RectF(originX - FRAME_DEPTH * scale, originY - FRAME_DEPTH * scale,
                originX + (boardWidth() + FRAME_DEPTH) * scale,
                originY + (boardHeight() + FRAME_DEPTH) * scale);
    }

    private float[] point(int square) {
        int x = square % position.cols, y = square / position.cols;
        if (flipped) {
            x = position.cols - 1 - x;
            y = position.rows - 1 - y;
        }
        return position.xq ? new float[]{35 + x * 50, 35 + (9 - y) * 50}
                : new float[]{30 + x * 60, 30 + (7 - y) * 60};
    }

    private void ink(int color, Paint.Style style, float width) {
        paint.reset();
        paint.setAntiAlias(true);
        paint.setColor(color);
        paint.setStyle(style);
        paint.setStrokeWidth(width);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        canvas.save();
        canvas.translate(originX, originY);
        canvas.scale(scale, scale);
        drawBoard(canvas);
        drawMarks(canvas);
        drawPieces(canvas);
        canvas.restore();
    }

    private void drawBoard(Canvas canvas) {
        float width = boardWidth(), height = boardHeight();
        ink(0xff0b1c18, Paint.Style.FILL, 0);
        paint.setShadowLayer(11, 0, 5, 0x95091612);
        canvas.drawRoundRect(-10, -10, width + 10, height + 10, 11, 11, paint);
        paint.clearShadowLayer();
        paint.setShader(new LinearGradient(0, -10, width, height + 10,
                new int[]{0xffb69461, 0xff5e4a34, 0xff957347, 0xff2d2921}, null, Shader.TileMode.CLAMP));
        canvas.drawRoundRect(-9, -9, width + 9, height + 9, 10, 10, paint);
        paint.setShader(null);
        ink(0xff382d22, Paint.Style.FILL, 0);
        canvas.drawRoundRect(-3, -3, width + 3, height + 3, 5, 5, paint);
        if (position.xq) drawXiangqi(canvas, width, height);
        else drawChess(canvas);
    }

    private void drawXiangqi(Canvas canvas, float width, float height) {
        ink(0xffe4d1a4, Paint.Style.FILL, 0);
        paint.setShader(new LinearGradient(0, 0, width, height,
                new int[]{0xffffefc9, 0xffe5cfa1, 0xffd5b783}, null, Shader.TileMode.CLAMP));
        canvas.drawRect(0, 0, width, height, paint);
        paint.setShader(null);

        ink(0x11704422, Paint.Style.STROKE, .6f);
        for (int i = 0; i < 85; i++) {
            int y = 3 + i * 6, x = 4 + (i * 19 % 67);
            canvas.drawLine(x, y, width - (i * 27 % 92) - 3, y + i % 3 - 1, paint);
        }
        ink(0x1f73866e, Paint.Style.FILL, 0);
        canvas.drawRect(23, 236, 447, 284, paint);

        int line = 0xff715e40;
        ink(line, Paint.Style.STROKE, 1.2f);
        for (int i = 0; i < 10; i++) canvas.drawLine(35, 35 + i * 50, 435, 35 + i * 50, paint);
        for (int i = 0; i < 9; i++) {
            int x = 35 + i * 50;
            boolean edge = i == 0 || i == 8;
            canvas.drawLine(x, 35, x, edge ? 485 : 235, paint);
            if (!edge) canvas.drawLine(x, 285, x, 485, paint);
        }
        canvas.drawLine(185, 35, 285, 135, paint);
        canvas.drawLine(285, 35, 185, 135, paint);
        canvas.drawLine(185, 385, 285, 485, paint);
        canvas.drawLine(285, 385, 185, 485, paint);
        canvas.drawRoundRect(21, 21, 449, 499, 3, 3, paint);
        for (int rank : new int[]{2, 7}) {
            for (int file : new int[]{1, 7}) positionMark(canvas, 35 + file * 50, 35 + rank * 50, true, true);
        }
        for (int rank : new int[]{3, 6}) {
            for (int file : new int[]{0, 2, 4, 6, 8}) {
                positionMark(canvas, 35 + file * 50, 35 + rank * 50, file > 0, file < 8);
            }
        }
        ink(0xff766143, Paint.Style.FILL, 0);
        paint.setTypeface(PIECE_TYPE);
        paint.setTextSize(21);
        paint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText("楚  河", 135, 267, paint);
        canvas.drawText("汉  界", 335, 267, paint);
    }

    private void positionMark(Canvas canvas, float x, float y, boolean left, boolean right) {
        for (int dx : new int[]{-1, 1}) {
            if ((dx < 0 && !left) || (dx > 0 && !right)) continue;
            for (int dy : new int[]{-1, 1}) {
                canvas.drawLine(x + 5 * dx, y + 5 * dy, x + 12 * dx, y + 5 * dy, paint);
                canvas.drawLine(x + 5 * dx, y + 5 * dy, x + 5 * dx, y + 12 * dy, paint);
            }
        }
    }

    private void drawChess(Canvas canvas) {
        for (int row = 0; row < 8; row++) {
            for (int col = 0; col < 8; col++) {
                boolean light = (row + col) % 2 == 0;
                ink(light ? 0xffeee5d1 : 0xff668575, Paint.Style.FILL, 0);
                canvas.drawRect(col * 60, row * 60, col * 60 + 60, row * 60 + 60, paint);
                if (col == 0 || row == 7) {
                    ink(light ? 0xff4c6b5d : 0xfff3ead5, Paint.Style.FILL, 0);
                    paint.setTextSize(9);
                    if (col == 0) canvas.drawText(Integer.toString(flipped ? row + 1 : 8 - row),
                            3, row * 60 + 11, paint);
                    if (row == 7) canvas.drawText(Character.toString((char) (flipped ? 'h' - col : 'a' + col)),
                            col * 60 + 51, 477, paint);
                }
            }
        }
    }

    private void drawMarks(Canvas canvas) {
        if (lastMove != null) {
            float[] from = point(lastMove.from()), to = point(lastMove.to());
            ink(0x79649a69, Paint.Style.STROKE, position.xq ? 3f : 4f);
            canvas.drawCircle(from[0], from[1], position.xq ? 20 : 24, paint);
            ink(0x807eac72, Paint.Style.FILL, 0);
            canvas.drawCircle(to[0], to[1], position.xq ? 24 : 28, paint);
        }
        if (hintMove != null) {
            float[] from = point(hintMove.from()), to = point(hintMove.to());
            ink(0xbba76b2f, Paint.Style.STROKE, 6f);
            paint.setStrokeCap(Paint.Cap.ROUND);
            canvas.drawLine(from[0], from[1], to[0], to[1], paint);
            canvas.drawCircle(to[0], to[1], 25, paint);
        }
    }

    private void drawPieces(Canvas canvas) {
        int rookFrom = -1, rookTo = -1;
        if (moving != null && !position.xq
                && Character.toLowerCase(movingBefore.board[moving.from()]) == 'k'
                && Math.abs(moving.to() - moving.from()) == 2) {
            boolean shortSide = moving.to() > moving.from();
            rookFrom = moving.from() / 8 * 8 + (shortSide ? 7 : 0);
            rookTo = moving.from() + (shortSide ? 1 : -1);
        }

        for (int square = 0; square < position.board.length; square++) {
            char piece = position.board[square];
            if (piece == 0 || dragging && square == down
                    || moving != null && (square == moving.to() || square == rookTo)) continue;
            float[] center = point(square);
            if (square == selected) {
                ink(JADE, Paint.Style.STROKE, 2.5f);
                canvas.drawCircle(center[0], center[1], position.xq ? 24 : 28, paint);
            }
            drawPiece(canvas, piece, center[0], center[1], square == selected ? 1.05f : 1f, 1f);
        }

        int targetFrom = dragging ? down : selected;
        if (targetFrom >= 0 && hints) {
            for (Rules.Move move : position.legal()) {
                if (move.from() != targetFrom) continue;
                float[] center = point(move.to());
                boolean capture = position.board[move.to()] != 0;
                ink(capture ? COPPER : 0xc6407659, capture ? Paint.Style.STROKE : Paint.Style.FILL, 2.5f);
                canvas.drawCircle(center[0], center[1], capture ? 24 : 5, paint);
            }
        }
        if (moving != null) {
            drawFlight(canvas);
            if (rookFrom >= 0) movingPiece(canvas, new Rules.Move(rookFrom, rookTo), movingBefore.board[rookFrom]);
        }
        if (dragging && down >= 0) drawPiece(canvas, position.board[down], fingerX, fingerY, 1.1f, 1f);
    }

    private void drawFlight(Canvas canvas) {
        float[] from = point(moving.from()), to = point(moving.to());
        ink(JADE, Paint.Style.STROKE, 5f);
        paint.setAlpha((int) (140 * Math.sin(progress * Math.PI)));
        paint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(from[0], from[1], from[0] + (to[0] - from[0]) * progress,
                from[1] + (to[1] - from[1]) * progress, paint);
        if (progress > .65f) {
            ink(JADE, Paint.Style.STROKE, 2f);
            paint.setAlpha((int) (190 * (1 - progress) / .35f));
            canvas.drawCircle(to[0], to[1], 21 + (progress - .65f) * 49, paint);
        }
        int square = moving.to();
        char captured = movingBefore.board[square];
        if (!position.xq && captured == 0 && square == movingBefore.ep
                && Character.toLowerCase(movingBefore.board[moving.from()]) == 'p') {
            square = moving.from() / 8 * 8 + moving.to() % 8;
            captured = movingBefore.board[square];
        }
        if (captured != 0 && progress < .95f) {
            float[] p = point(square);
            drawPiece(canvas, captured, p[0], p[1], 1f,
                    Math.max(0f, 1f - (progress - .55f) / .4f));
        }
        movingPiece(canvas, moving, movingBefore.board[moving.from()]);
    }

    private void movingPiece(Canvas canvas, Rules.Move move, char piece) {
        float[] from = point(move.from()), to = point(move.to());
        float time = Math.min(1, progress / .88f);
        drawPiece(canvas, piece, from[0] + (to[0] - from[0]) * time, from[1] + (to[1] - from[1]) * time,
                1 + (float) Math.sin(time * Math.PI) * .08f, 1);
    }

    private void drawPiece(Canvas canvas, char piece, float x, float y, float magnification, float opacity) {
        canvas.save();
        canvas.translate(x, y);
        canvas.scale(magnification, magnification);
        boolean white = Rules.side(piece);
        if (face && white == flipped) canvas.rotate(180);

        float radius = position.xq ? 20.6f : 24f;
        int alpha = Math.round(Math.min(opacity, 1f) * 255);
        ink(white ? 0xff8e5c42 : 0xff182a22, Paint.Style.FILL, 0);
        paint.setAlpha(alpha);
        paint.setShadowLayer(3.2f, 0, 3.2f, 0x97362517);
        canvas.drawCircle(0, 2.9f, radius, paint);
        paint.clearShadowLayer();
        paint.setShader(new RadialGradient(-8, -12, radius * 2.2f,
                white ? new int[]{0xfffffdf0, 0xffefdfbd, 0xffcfaa7f}
                        : new int[]{0xff51685c, 0xff263a32, 0xff172721}, null, Shader.TileMode.CLAMP));
        canvas.drawCircle(0, 0, radius, paint);
        paint.setShader(null);

        ink(white ? 0xff9f6346 : 0xff8aab94, Paint.Style.STROKE, 1f);
        paint.setAlpha(Math.round(alpha * .74f));
        canvas.drawCircle(0, 0, radius - 3.1f, paint);
        ink(white ? position.xq ? COPPER : 0xff2d483a : 0xfff3f4da, Paint.Style.FILL, 0);
        paint.setAlpha(alpha);
        paint.setTypeface(PIECE_TYPE);
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTextSize(position.xq ? 25f : 37f);
        int symbol = "kqrbnp".indexOf(Character.toLowerCase(piece));
        String label = position.xq ? position.label(piece) : CHESS_SYMBOLS.substring(symbol, symbol + 1);
        Paint.FontMetrics metrics = paint.getFontMetrics();
        canvas.drawText(label, 0, -(metrics.ascent + metrics.descent) / 2, paint);
        canvas.restore();
    }

    private int hit(float x, float y) {
        float boardX = (x - originX) / scale, boardY = (y - originY) / scale;
        int file = position.xq ? Math.round((boardX - 35) / 50) : (int) Math.floor(boardX / 60);
        int row = position.xq ? Math.round((boardY - 35) / 50) : (int) Math.floor(boardY / 60);
        if (file < 0 || file >= position.cols || row < 0 || row >= position.rows) return -1;
        return flipped ? row * position.cols + position.cols - 1 - file
                : (position.rows - 1 - row) * position.cols + file;
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if (disabled || moving != null) {
            clearGesture();
            return true;
        }
        int square = hit(event.getX(), event.getY());
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                down = square;
                downX = event.getX();
                downY = event.getY();
                return true;
            }
            case MotionEvent.ACTION_MOVE -> {
                boolean ownPiece = down >= 0 && position.board[down] != 0
                        && Rules.side(position.board[down]) == position.white;
                if (ownPiece && (dragging || Math.hypot(event.getX() - downX, event.getY() - downY) > touchSlop)) {
                    if (!dragging) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                    dragging = true;
                    fingerX = (event.getX() - originX) / scale;
                    fingerY = (event.getY() - originY) / scale;
                    invalidate();
                }
                return true;
            }
            case MotionEvent.ACTION_UP -> {
                int from = down;
                boolean moved = dragging;
                clearGesture();
                invalidate();
                if (square < 0 || from < 0) return true;
                if (moved) {
                    if (from != square) onMove.accept(from, square);
                } else {
                    performClick();
                    if (selected >= 0 && selected != square && (position.board[square] == 0
                            || Rules.side(position.board[square]) != position.white)) onMove.accept(selected, square);
                    else onSelect.accept(square);
                }
                return true;
            }
            case MotionEvent.ACTION_CANCEL -> {
                clearGesture();
                invalidate();
                return true;
            }
            default -> { return true; }
        }
    }

    private void clearGesture() {
        down = -1;
        dragging = false;
    }

    @Override public boolean performClick() { return super.performClick(); }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) animator.cancel();
        clearGesture();
        super.onDetachedFromWindow();
    }
}
