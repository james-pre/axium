package app.axium.calendar;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.VelocityTracker;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;
import org.nativescript.widgets.GridLayout;

/** Shows the middle one of three pages, with the ones beside it a swipe away. */
public class PagerLayout extends GridLayout {
	public interface Listener {
		/** Runs when a swipe starts. */
		void onStart();

		/** Runs once a swipe ends on another page, which must become the middle one. */
		void onPage(int direction);

		/** Runs while pinching around a height in this view, in pixels. */
		void onScale(float factor, float focus);

		/** Runs once pinching ends. */
		void onScaleEnd();
	}

	/** In milliseconds */
	private static final int MAX_DURATION = 260;

	private final int touchSlop;
	private final int minimumVelocity;
	private final ScaleGestureDetector scaleDetector;
	private Listener listener;
	private VelocityTracker velocity;
	private ValueAnimator animator;
	private float startX;
	private float startY;
	private float offset;
	private boolean dragging;
	private boolean scaling;

	public PagerLayout(Context context) {
		super(context);
		ViewConfiguration configuration = ViewConfiguration.get(context);
		touchSlop = configuration.getScaledTouchSlop();
		minimumVelocity = configuration.getScaledMinimumFlingVelocity() * 4;
		setClipChildren(true);
		scaleDetector = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
			@Override
			public boolean onScaleBegin(ScaleGestureDetector detector) {
				return !dragging;
			}

			@Override
			public boolean onScale(ScaleGestureDetector detector) {
				if (listener != null) listener.onScale(detector.getScaleFactor(), detector.getFocusY());
				return true;
			}

			@Override
			public void onScaleEnd(ScaleGestureDetector detector) {
				if (listener != null) listener.onScaleEnd();
			}
		});
		scaleDetector.setQuickScaleEnabled(false);
	}

	public void setListener(Listener value) {
		listener = value;
	}

	/** Puts each page beside the one before it. */
	private void arrange() {
		for (int i = 0; i < getChildCount(); i++) getChildAt(i).setTranslationX((i - 1) * getWidth() + offset);
	}

	@Override
	protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
		super.onLayout(changed, left, top, right, bottom);
		arrange();
	}

	/** Leaves touches to the pages until pinching starts. */
	@Override
	public boolean dispatchTouchEvent(MotionEvent event) {
		if (event.getActionMasked() == MotionEvent.ACTION_DOWN) scaling = false;
		scaleDetector.onTouchEvent(event);
		if (scaling) return true;
		if (!scaleDetector.isInProgress()) return super.dispatchTouchEvent(event);

		scaling = true;
		MotionEvent cancel = MotionEvent.obtain(event);
		cancel.setAction(MotionEvent.ACTION_CANCEL);
		super.dispatchTouchEvent(cancel);
		cancel.recycle();
		return true;
	}

	@Override
	public boolean onInterceptTouchEvent(MotionEvent event) {
		switch (event.getActionMasked()) {
			case MotionEvent.ACTION_DOWN:
				finishAnimation();
				startX = event.getX();
				startY = event.getY();
				dragging = false;
				return false;
			case MotionEvent.ACTION_MOVE:
				return startsDragging(event);
			default:
				return false;
		}
	}

	private boolean startsDragging(MotionEvent event) {
		if (dragging) return true;
		float distanceX = Math.abs(event.getX() - startX);
		if (event.getPointerCount() > 1 || distanceX < touchSlop || distanceX < Math.abs(event.getY() - startY) * 1.5f) return false;

		dragging = true;
		startX = event.getX();
		velocity = VelocityTracker.obtain();
		getParent().requestDisallowInterceptTouchEvent(true);
		if (listener != null) listener.onStart();
		return true;
	}

	@Override
	public boolean onTouchEvent(MotionEvent event) {
		if (event.getActionMasked() == MotionEvent.ACTION_DOWN) return true;
		if (!startsDragging(event)) return true;
		velocity.addMovement(event);

		switch (event.getActionMasked()) {
			case MotionEvent.ACTION_MOVE:
				offset = Math.max(-getWidth(), Math.min(getWidth(), event.getX() - startX));
				arrange();
				break;
			case MotionEvent.ACTION_UP:
				velocity.computeCurrentVelocity(1000);
				settle(velocity.getXVelocity());
				stopDragging();
				break;
			case MotionEvent.ACTION_CANCEL:
				settle(0);
				stopDragging();
				break;
		}
		return true;
	}

	private void stopDragging() {
		dragging = false;
		velocity.recycle();
		velocity = null;
	}

	private void settle(float speed) {
		boolean isFling = Math.abs(speed) > minimumVelocity;
		boolean leaves = isFling ? speed * offset > 0 : Math.abs(offset) > getWidth() / 2f;
		moveTo(leaves ? -(int) Math.signum(offset) : 0);
	}

	private void moveTo(int direction) {
		float target = -direction * getWidth();
		animator = ValueAnimator.ofFloat(offset, target);
		animator.setDuration((long) (MAX_DURATION * Math.min(1, 0.4f + Math.abs(target - offset) / Math.max(1, getWidth()))));
		animator.setInterpolator(new DecelerateInterpolator());
		animator.addUpdateListener(animation -> {
			offset = (float) animation.getAnimatedValue();
			arrange();
		});
		animator.addListener(new AnimatorListenerAdapter() {
			@Override
			public void onAnimationEnd(Animator animation) {
				animator = null;
				if (direction != 0 && listener != null) listener.onPage(direction);
				offset = 0;
				arrange();
			}
		});
		animator.start();
	}

	private void finishAnimation() {
		if (animator != null) animator.end();
	}
}
