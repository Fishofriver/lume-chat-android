package com.lume.chat;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;
import androidx.core.graphics.ColorUtils;

/** Renders the cold-start sequence over the app while its WebView initializes. */
final class LumeLaunchView extends View {
    private static final long DURATION_MS = 5000L;
    private static final float TILE_LANDED = 2.05f;
    private static final float STAR_LANDED = TILE_LANDED + .50f;
    private static final float STAR_ENTERS = 1.74f;
    private static final float WHITE_FRAME = 4.02f;
    private static final float REVEAL_START = 4.08f;
    private static final int TILE_VIOLET = 0xff8b5cf6;
    private static final int TILE_ORCHID = 0xffe879f9;
    private static final int TILE_AMBER = 0xfffbbf24;
    private static final int PINK = 0xffe879f9;
    private static final int[] TRAIL_SIDES = {1, -1};
    private static final RectF TILE = new RectF(-32f, -32f, 32f, 32f);

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint backdropPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final RectF backdropBounds = new RectF();
    private final Path star = new Path();
    private final Path trail = new Path();
    private final LinearGradient tileGradient = new LinearGradient(-32f, -32f, 32f, 32f,
            new int[]{TILE_VIOLET, TILE_ORCHID, TILE_AMBER}, new float[]{0f, .55f, 1f}, Shader.TileMode.CLAMP);
    private final View decor;
    private final int[] backdropColors;
    private final GradientDrawable windowBackdrop;
    private final ColorDrawable windowFade = new ColorDrawable();
    private Bitmap backdrop;
    private final boolean dark;
    private final float density;
    private final Runnable onReveal;
    private final Runnable onDismiss;
    private final Runnable startFallback = this::start;
    private ValueAnimator animator;
    private boolean dismissed;
    private boolean revealed;
    private float time;

    LumeLaunchView(View decor, boolean dark, Runnable onReveal, Runnable onDismiss) {
        super(decor.getContext());
        this.decor = decor;
        this.dark = dark;
        this.onReveal = onReveal;
        this.onDismiss = onDismiss;
        int background = getContext().getColor(dark ? R.color.lume_launch_violet_dark : R.color.lume_launch_violet_light);
        backdropColors = dark
                ? new int[]{0xff171024, background, 0xff32214e}
                : new int[]{0xfffcf7fe, background, 0xffefe5f9};
        windowBackdrop = new GradientDrawable(GradientDrawable.Orientation.TL_BR, backdropColors);
        density = getResources().getDisplayMetrics().density;
        star.moveTo(0f, -23.5f);
        star.cubicTo(2.2f, -9.4f, 9.3f, -2.2f, 23.5f, 0f);
        star.cubicTo(9.3f, 2.2f, 2.2f, 9.3f, 0f, 23.5f);
        star.cubicTo(-2.2f, 9.3f, -9.3f, 2.2f, -23.5f, 0f);
        star.cubicTo(-9.3f, -2.2f, -2.2f, -9.4f, 0f, -23.5f);
        star.close();
        paint.setStrokeCap(Paint.Cap.ROUND);
        setClickable(true);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void scheduleFallback() {
        postDelayed(startFallback, 500L);
    }

    void applyWindowBackground() {
        if (time < 3.62f) {
            if (decor.getBackground() != windowBackdrop) decor.setBackground(windowBackdrop);
            return;
        }
        int canvasColor = LumeLaunchPreferences.isDark(getContext())
                ? LumeLaunchPreferences.DARK_CANVAS : LumeLaunchPreferences.LIGHT_CANVAS;
        int color = time < REVEAL_START
                ? ColorUtils.blendARGB(backdropColors[1], Color.WHITE, smooth(3.62f, WHITE_FRAME, time))
                : ColorUtils.blendARGB(Color.WHITE, canvasColor, smooth(REVEAL_START, 5f, time));
        windowFade.setColor(color);
        if (decor.getBackground() != windowFade) decor.setBackground(windowFade);
    }

    void start() {
        removeCallbacks(startFallback);
        if (dismissed || animator != null || !isAttachedToWindow()) return;
        animator = ValueAnimator.ofFloat(0f, DURATION_MS / 1000f);
        animator.setDuration(DURATION_MS);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(value -> {
            boolean wasWhite = time >= WHITE_FRAME;
            time = (float) value.getAnimatedValue();
            if (time >= WHITE_FRAME) revealContent();
            if (time >= REVEAL_START) setAlpha(1f - smooth(REVEAL_START, 5f, time));
            applyWindowBackground();
            // After the white frame, the renderer only needs to update the overlay's opacity.
            if (!wasWhite) invalidate();
        });
        animator.addListener(new AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(Animator animation) {
                dismiss();
            }
        });
        animator.start();
    }

    void dismiss() {
        if (dismissed) return;
        dismissed = true;
        revealContent();
        removeCallbacks(startFallback);
        if (animator != null) {
            animator.removeAllListeners();
            animator.removeAllUpdateListeners();
            animator.cancel();
            animator = null;
        }
        if (getParent() instanceof ViewGroup) ((ViewGroup) getParent()).removeView(this);
        onDismiss.run();
    }

    private void revealContent() {
        if (revealed) return;
        revealed = true;
        onReveal.run();
    }

    @Override
    public boolean hasOverlappingRendering() {
        // Alpha changes only after onDraw has switched to a single opaque fill.
        return false;
    }

    @Override
    protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        if (width <= 0 || height <= 0) return;
        backdropBounds.set(0f, 0f, width, height);
        float scale = Math.min(1f, 256f / Math.max(width, height));
        int textureWidth = Math.max(1, Math.round(width * scale));
        int textureHeight = Math.max(1, Math.round(height * scale));
        backdrop = Bitmap.createBitmap(textureWidth, textureHeight, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(backdrop);
        Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG);
        brush.setShader(new LinearGradient(0f, 0f, textureWidth, textureHeight,
                backdropColors, null, Shader.TileMode.CLAMP));
        canvas.drawRect(0f, 0f, textureWidth, textureHeight, brush);
        float radius = Math.min(textureWidth, textureHeight) * .55f;
        float x = textureWidth * .5f;
        float y = textureHeight * .5f;
        brush.setShader(new RadialGradient(x, y, radius,
                dark ? 0x527f51d1 : 0x1eb69aef, 0x00b69aef, Shader.TileMode.CLAMP));
        canvas.drawCircle(x, y, radius, brush);
        backdrop.prepareToDraw();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (time >= WHITE_FRAME) {
            canvas.drawColor(Color.WHITE);
            return;
        }
        if (backdrop != null) {
            canvas.drawBitmap(backdrop, null, backdropBounds, backdropPaint);
        } else {
            canvas.drawColor(backdropColors[1]);
        }
        float unit = Math.min(density, Math.min(getWidth(), getHeight()) / 335f);
        if (unit <= 0f) return;
        float width = getWidth() / unit;
        float height = getHeight() / unit;
        canvas.save();
        canvas.translate(getWidth() * .5f, getHeight() * .5f);
        canvas.scale(unit, unit);

        float roll = progress(.08f, TILE_LANDED, time);
        float distance = 1f - (float) Math.pow(1f - roll, 1.85);
        float tilt = -360f * (1f - distance);
        float radians = (float) Math.toRadians(tilt);
        float cornerHeight = 14f * ((float) Math.abs(Math.sin(radians))
                + (float) Math.abs(Math.cos(radians)) - 1f);
        float hop = arc(roll, 0f, .46f, 46f)
                + arc(roll, .46f, .72f, 27f)
                + arc(roll, .72f, .91f, 13f)
                + arc(roll, .91f, 1f, 4f);
        float x = (-width * .5f - 93f) * (1f - distance);
        float impact = smooth(STAR_LANDED, 2.65f, time) - smooth(2.65f, 2.94f, time);
        float y = -cornerHeight - hop + 8f * impact;
        float baseScale = 1.68f;

        paint.setColor(dark ? 0xff846cc0 : 0xff8c6ba4);
        paint.setAlpha(Math.round((dark ? 43f : 24f) * (1f - .62f * hop / 46f)));
        float shadowWidth = 36f + 11f * hop / 46f;
        canvas.drawOval(x - shadowWidth, 60f, x + shadowWidth, 68f, paint);

        canvas.save();
        canvas.translate(x, y);
        canvas.rotate(tilt);
        canvas.scale(baseScale * (1f + .10f * impact), baseScale * (1f - .14f * impact));
        paint.setShader(tileGradient);
        paint.setAlpha(255);
        canvas.drawRoundRect(TILE, 18f, 18f, paint);
        paint.setShader(null);
        canvas.restore();

        if (time >= STAR_ENTERS && time < STAR_LANDED) {
            drawComet(canvas, width, height, baseScale);
        } else if (time >= STAR_LANDED) {
            float bloom = smooth(3.12f, WHITE_FRAME, time);
            float coverScale = (float) Math.hypot(width, height) / 14f;
            float expansion = bloom * bloom;
            float starScale = baseScale * (1f + .10f * impact);
            starScale += (coverScale - baseScale) * expansion;
            canvas.save();
            canvas.translate(0f, (y + 2.5f * baseScale) * (1f - bloom));
            canvas.scale(starScale, starScale, 0f, 0f);
            paint.setColor(Color.WHITE);
            canvas.drawPath(star, paint);
            canvas.restore();
        }
        canvas.restore();
    }

    private void drawComet(Canvas canvas, float width, float height, float baseScale) {
        float flight = progress(STAR_ENTERS, STAR_LANDED, time);
        float p = flight * (.70f + .30f * flight);
        float tailFade = smooth(0f, .14f, flight) * (1f - smooth(.85f, 1f, flight));
        drawTrail(canvas, width, height, p, tailFade, 6f, PINK);
        drawTrail(canvas, width, height, p, tailFade, 1.8f, 0xfffff1fc);
        canvas.save();
        canvas.translate(flightX(width, p), flightY(height, p));
        canvas.rotate(-37f * (1f - p));
        float size = baseScale * (.42f + .58f * p);
        canvas.scale(size, size);
        paint.setColor(0xffbf87ee);
        paint.setAlpha(Math.round(245f * tailFade));
        paint.setStrokeWidth(2.4f);
        paint.setStyle(Paint.Style.STROKE);
        canvas.drawPath(star, paint);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Color.WHITE);
        canvas.drawPath(star, paint);
        canvas.restore();
    }

    private void drawTrail(Canvas canvas, float width, float height, float p, float opacity,
                           float halfWidth, int color) {
        float tail = Math.max(0f, p - .34f);
        trail.rewind();
        trail.moveTo(flightX(width, tail), flightY(height, tail));
        for (int side : TRAIL_SIDES) {
            for (int i = 0; i <= 6; i++) {
                float fraction = (side > 0 ? i : 6 - i) / 6f;
                float at = tail + (p - tail) * fraction;
                float thickness = halfWidth * fraction * fraction * side;
                trail.lineTo(flightX(width, at) + .82f * thickness, flightY(height, at) + .57f * thickness);
            }
        }
        trail.close();
        paint.setColor(color);
        paint.setAlpha(Math.round(193f * opacity));
        canvas.drawPath(trail, paint);
    }

    private static float flightX(float width, float p) {
        float q = 1f - p;
        return width * (.56f * q * q + .87f * q * p);
    }

    private static float flightY(float height, float p) {
        float q = 1f - p;
        return height * (-.57f * q * q - .21f * q * p) + 4.2f * p * p;
    }

    private static float arc(float value, float start, float end, float amplitude) {
        float p = progress(start, end, value);
        return 4f * p * (1f - p) * amplitude;
    }

    private static float progress(float start, float end, float value) {
        return Math.max(0f, Math.min(1f, (value - start) / (end - start)));
    }

    private static float smooth(float start, float end, float value) {
        float p = progress(start, end, value);
        return p * p * (3f - 2f * p);
    }
}
