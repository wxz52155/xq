package cc.nanpo.xq;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.view.ContextThemeWrapper;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.color.MaterialColors;

final class NativeUi {
    static final int TABLE = 0xff142620;
    static final int ON_TABLE = 0xfff3f5e9;
    static final int TABLE_MUTED = 0xffa4bcb0;
    static final int TABLE_ACCENT = 0xffa8e5c8;

    final Context context;
    final int surface, container, onSurface, muted, primary, outline;
    final boolean dark;

    NativeUi(Context base, boolean dark) {
        this.dark = dark;
        context = new ContextThemeWrapper(base, dark ? R.style.AppThemeDark : R.style.AppTheme);
        surface = color(com.google.android.material.R.attr.colorSurface);
        container = color(com.google.android.material.R.attr.colorSurfaceContainer);
        onSurface = color(com.google.android.material.R.attr.colorOnSurface);
        muted = color(com.google.android.material.R.attr.colorOnSurfaceVariant);
        primary = color(com.google.android.material.R.attr.colorPrimary);
        outline = color(com.google.android.material.R.attr.colorOutlineVariant);
    }

    private int color(int attr) {
        return MaterialColors.getColor(context, attr, 0);
    }

    int dp(float n) {
        return Math.round(n * context.getResources().getDisplayMetrics().density);
    }

    LinearLayout column() {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    LinearLayout row() {
        LinearLayout layout = new LinearLayout(context);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    TextView text(CharSequence label, int size, boolean strong) {
        TextView view = new TextView(context);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(onSurface);
        view.setGravity(Gravity.CENTER_VERTICAL);
        if (strong) view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return view;
    }

    MaterialToolbar toolbar(String title) {
        MaterialToolbar toolbar = new MaterialToolbar(context);
        toolbar.setTitle(title);
        toolbar.setTitleTextColor(onSurface);
        toolbar.setSubtitleTextColor(muted);
        toolbar.setNavigationIconTint(onSurface);
        toolbar.setBackgroundColor(surface);
        return toolbar;
    }

    ImageButton icon(int drawable, String label, int tint, Runnable callback) {
        ImageButton button = new ImageButton(context);
        button.setImageResource(drawable);
        button.setImageTintList(ColorStateList.valueOf(tint));
        button.setScaleType(ImageButton.ScaleType.CENTER);
        button.setContentDescription(label);
        button.setTooltipText(label);
        TypedValue background = new TypedValue();
        context.getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, background, true);
        button.setBackgroundResource(background.resourceId);
        button.setOnClickListener(v -> callback.run());
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
        return button;
    }

    MaterialButton filled(String label, int icon, Runnable callback) {
        MaterialButton button = new MaterialButton(context);
        button.setText(label);
        if (icon != 0) button.setIconResource(icon);
        button.setMinHeight(dp(52));
        button.setOnClickListener(v -> callback.run());
        return button;
    }

    void clickable(View view, boolean selected, Runnable callback) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(selected ? color(com.google.android.material.R.attr.colorSecondaryContainer) : 0);
        background.setCornerRadius(dp(12));
        int ripple = (onSurface & 0x00ffffff) | 0x18000000;
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(ripple), background, null));
        view.setFocusable(true);
        view.setOnClickListener(v -> callback.run());
    }

    View divider() {
        View line = new View(context);
        line.setBackgroundColor(outline);
        line.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(1)));
        return line;
    }
}
