package app.axium.files;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.LruCache;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.widget.OverScroller;
import java.io.File;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows a PDF's pages in a column that can be scrolled and zoomed. */
public class PdfView extends View {
	private static final float MAX_ZOOM = 6;
	private static final float DOUBLE_TAP_ZOOM = 2.5f;
	private static final int CACHED_PAGES = 8;
	/** In milliseconds */
	private static final int SHARPEN_DELAY = 120;

	/** The part of the document on screen, rendered at the zoom it was shown with. */
	private static class Detail {
		Bitmap bitmap;
		float zoom;
		float left;
		float top;
	}

	private final PdfRenderer renderer;
	/** The renderer can only be used by one thread, with one page open at a time. */
	private final ExecutorService worker = Executors.newSingleThreadExecutor();
	private final OverScroller scroller;
	private final GestureDetector gestures;
	private final ScaleGestureDetector scaleGestures;
	private final LruCache<Integer, Bitmap> pages = new LruCache<>(CACHED_PAGES);
	private final Set<Integer> rendering = new HashSet<>();
	private final Paint paper = new Paint();
	private final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
	private final Runnable sharpen = this::renderDetail;
	/** In pixels */
	private final float gap;

	/** Each page's height divided by its width, or `null` until they are read */
	private float[] ratios;
	/** Each page's position, in pixels when not zoomed */
	private RectF[] frames = new RectF[0];
	/** In pixels when not zoomed */
	private float contentHeight;

	private float zoom = 1;
	private float offsetX;
	private float offsetY;
	private Detail detail;
	private ValueAnimator zooming;
	private boolean closed;

	private volatile int firstNeeded;
	private volatile int lastNeeded;

	public PdfView(Context context, String path) throws IOException {
		super(context, null, android.R.attr.scrollViewStyle);
		renderer = new PdfRenderer(ParcelFileDescriptor.open(new File(path), ParcelFileDescriptor.MODE_READ_ONLY));
		scroller = new OverScroller(context);
		gap = 8 * getResources().getDisplayMetrics().density;
		paper.setColor(Color.WHITE);
		setWillNotDraw(false);

		gestures = new GestureDetector(context, new GestureDetector.SimpleOnGestureListener() {
			@Override
			public boolean onDown(MotionEvent event) {
				scroller.forceFinished(true);
				return true;
			}

			@Override
			public boolean onScroll(MotionEvent start, MotionEvent event, float distanceX, float distanceY) {
				moveTo(offsetX + distanceX, offsetY + distanceY);
				return true;
			}

			@Override
			public boolean onFling(MotionEvent start, MotionEvent event, float velocityX, float velocityY) {
				scroller.fling(
					(int) offsetX, (int) offsetY, (int) -velocityX, (int) -velocityY, 0, (int) maxOffsetX(), 0, (int) maxOffsetY());
				postInvalidateOnAnimation();
				return true;
			}

			@Override
			public boolean onDoubleTap(MotionEvent event) {
				animateZoom(zoom > 1 ? 1 : DOUBLE_TAP_ZOOM, event.getX(), event.getY());
				return true;
			}
		});

		scaleGestures = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
			@Override
			public boolean onScale(ScaleGestureDetector detector) {
				zoomTo(zoom * detector.getScaleFactor(), detector.getFocusX(), detector.getFocusY());
				return true;
			}
		});

		worker.execute(this::readPages);
	}

	/** Frees the document, after which the view can't be used. */
	public void close() {
		closed = true;
		removeCallbacks(sharpen);
		if (zooming != null) zooming.cancel();
		worker.execute(renderer::close);
		worker.shutdown();
	}

	private void readPages() {
		float[] read = new float[renderer.getPageCount()];
		for (int i = 0; i < read.length; i++) {
			try (PdfRenderer.Page page = renderer.openPage(i)) {
				read[i] = (float) page.getHeight() / page.getWidth();
			}
		}
		post(() -> {
			ratios = read;
			arrange();
		});
	}

	/** Places the pages in a column as wide as the view. */
	private void arrange() {
		if (ratios == null || getWidth() == 0) return;

		float width = getWidth() - 2 * gap;
		float top = gap;
		frames = new RectF[ratios.length];
		for (int i = 0; i < ratios.length; i++) {
			float height = width * ratios[i];
			frames[i] = new RectF(gap, top, gap + width, top + height);
			top += height + gap;
		}
		contentHeight = top;
		moveTo(offsetX, offsetY);
	}

	@Override
	protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
		super.onSizeChanged(width, height, oldWidth, oldHeight);
		if (width == oldWidth) {
			moveTo(offsetX, offsetY);
			return;
		}
		if (oldWidth > 0) {
			offsetX *= (float) width / oldWidth;
			offsetY *= (float) width / oldWidth;
		}
		pages.evictAll();
		detail = null;
		arrange();
	}

	private float maxOffsetX() {
		return getWidth() * (zoom - 1);
	}

	private float maxOffsetY() {
		return Math.max(0, contentHeight * zoom - getHeight());
	}

	private void moveTo(float x, float y) {
		offsetX = Math.max(0, Math.min(x, maxOffsetX()));
		offsetY = Math.max(0, Math.min(y, maxOffsetY()));
		awakenScrollBars();
		removeCallbacks(sharpen);
		if (zoom > 1) postDelayed(sharpen, SHARPEN_DELAY);
		invalidate();
	}

	/** Zooms while keeping what is at a point of the view in place. */
	private void zoomTo(float target, float focusX, float focusY) {
		float next = Math.max(1, Math.min(target, MAX_ZOOM));
		float factor = next / zoom;
		zoom = next;
		moveTo((offsetX + focusX) * factor - focusX, (offsetY + focusY) * factor - focusY);
	}

	private void animateZoom(float target, float focusX, float focusY) {
		if (zooming != null) zooming.cancel();
		zooming = ValueAnimator.ofFloat(zoom, target);
		zooming.addUpdateListener(animator -> zoomTo((float) animator.getAnimatedValue(), focusX, focusY));
		zooming.start();
	}

	@Override
	public boolean onTouchEvent(MotionEvent event) {
		scaleGestures.onTouchEvent(event);
		if (!scaleGestures.isInProgress()) gestures.onTouchEvent(event);
		return true;
	}

	@Override
	public void computeScroll() {
		if (!scroller.computeScrollOffset()) return;
		moveTo(scroller.getCurrX(), scroller.getCurrY());
		postInvalidateOnAnimation();
	}

	@Override
	protected int computeVerticalScrollRange() {
		return (int) (contentHeight * zoom);
	}

	@Override
	protected int computeVerticalScrollOffset() {
		return (int) offsetY;
	}

	@Override
	protected int computeVerticalScrollExtent() {
		return getHeight();
	}

	/** Where a page is in the view. */
	private RectF onScreen(RectF frame) {
		return new RectF(
			frame.left * zoom - offsetX, frame.top * zoom - offsetY, frame.right * zoom - offsetX, frame.bottom * zoom - offsetY);
	}

	private boolean isVisible(RectF area) {
		return area.bottom > 0 && area.top < getHeight();
	}

	@Override
	protected void onDraw(Canvas canvas) {
		if (closed) return;

		int first = -1;
		int last = -1;
		for (int i = 0; i < frames.length; i++) {
			RectF area = onScreen(frames[i]);
			if (!isVisible(area)) continue;
			if (first < 0) first = i;
			last = i;
			canvas.drawRect(area, paper);
			Bitmap page = pages.get(i);
			if (page != null) canvas.drawBitmap(page, null, area, smooth);
		}
		if (first < 0) return;

		if (detail != null && zoom > 1) drawDetail(canvas, detail);

		firstNeeded = Math.max(0, first - 1);
		lastNeeded = Math.min(frames.length - 1, last + 1);
		for (int i = first; i <= last; i++) renderPage(i);
		renderPage(lastNeeded);
		renderPage(firstNeeded);
	}

	private void drawDetail(Canvas canvas, Detail shown) {
		float factor = zoom / shown.zoom;
		float left = shown.left * factor - offsetX;
		float top = shown.top * factor - offsetY;
		RectF area = new RectF(left, top, left + shown.bitmap.getWidth() * factor, top + shown.bitmap.getHeight() * factor);
		canvas.drawBitmap(shown.bitmap, null, area, smooth);
	}

	private void renderPage(int index) {
		if (pages.get(index) != null || !rendering.add(index)) return;

		int width = Math.round(frames[index].width());
		int height = Math.max(1, Math.round(frames[index].height()));
		worker.execute(() -> {
			Bitmap bitmap = null;
			if (index >= firstNeeded && index <= lastNeeded) {
				bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
				bitmap.eraseColor(Color.WHITE);
				try (PdfRenderer.Page page = renderer.openPage(index)) {
					page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
				}
			}
			Bitmap rendered = bitmap;
			post(() -> {
				rendering.remove(index);
				if (rendered != null && rendered.getWidth() == Math.round(frames[index].width())) pages.put(index, rendered);
				invalidate();
			});
		});
	}

	/** Renders the visible part of the document at the current zoom, so it is sharp. */
	private void renderDetail() {
		if (closed || zoom <= 1 || getWidth() == 0 || getHeight() == 0) return;

		Detail next = new Detail();
		next.zoom = zoom;
		next.left = offsetX;
		next.top = offsetY;
		int width = getWidth();
		int height = getHeight();
		RectF[] areas = new RectF[frames.length];
		for (int i = 0; i < frames.length; i++) {
			RectF area = onScreen(frames[i]);
			if (isVisible(area)) areas[i] = area;
		}

		worker.execute(() -> {
			next.bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
			Canvas canvas = new Canvas(next.bitmap);
			for (int i = 0; i < areas.length; i++) {
				if (areas[i] == null) continue;
				canvas.drawRect(areas[i], paper);
				try (PdfRenderer.Page page = renderer.openPage(i)) {
					Matrix matrix = new Matrix();
					matrix.setScale(areas[i].width() / page.getWidth(), areas[i].height() / page.getHeight());
					matrix.postTranslate(areas[i].left, areas[i].top);
					page.render(next.bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
				}
			}
			post(() -> {
				detail = next;
				invalidate();
			});
		});
	}
}
