import { Utils } from '@nativescript/core';

function activity(): androidx.activity.ComponentActivity {
	return Utils.android.getCurrentActivity();
}

/**
 * Hides the system bars until the returned function runs.
 * Swiping from an edge shows them for a moment.
 */
export function enterFullscreen(): () => void {
	const current = activity();
	const window = current.getWindow();
	const { WindowInsetsControllerCompat, WindowInsetsCompat } = androidx.core.view;
	const controller = new WindowInsetsControllerCompat(window, window.getDecorView());

	controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
	controller.hide(WindowInsetsCompat.Type.systemBars());
	setCutoutMode(window, 'LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES');

	return () => {
		controller.show(WindowInsetsCompat.Type.systemBars());
		setCutoutMode(window, 'LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT');
		current.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
	};
}

/** Lets the window reach around the camera, on versions of Android with that option. */
function setCutoutMode(
	window: android.view.Window,
	mode: 'LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT' | 'LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES'
): void {
	if (android.os.Build.VERSION.SDK_INT < 28) return;
	const attributes = window.getAttributes();
	attributes.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams[mode];
	window.setAttributes(attributes);
}

/** Turns the screen to landscape, either way up, until full screen ends. */
export function useLandscape(): void {
	activity().setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
}

/** Lets the screen turn with the phone again, when `useLandscape` was used. */
export function useAnyOrientation(): void {
	activity().setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
}

function supportsPictureInPicture(): boolean {
	return Utils.android
		.getApplicationContext()
		.getPackageManager()
		.hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
}

/** Keeps a video over other apps in a small window. Needs the app's activity to declare `supportsPictureInPicture`. */
export class PictureInPicture {
	readonly supported = supportsPictureInPicture();
	/** Whether the app is in the small window */
	active = $state(false);

	private readonly activity = activity();
	private readonly listener = new androidx.core.util.Consumer<androidx.core.app.PictureInPictureModeChangedInfo>({
		accept: info => (this.active = info.isInPictureInPictureMode()),
	});

	constructor() {
		this.activity.addOnPictureInPictureModeChangedListener(this.listener);
	}

	private parameters(width: number, height: number): android.app.PictureInPictureParams.Builder {
		// Android refuses shapes outside of this range
		const ratio = Math.min(Math.max(width / height || 1, 0.42), 2.39);
		return new android.app.PictureInPictureParams.Builder().setAspectRatio(new android.util.Rational(Math.round(ratio * 1000), 1000));
	}

	enter(width: number, height: number): void {
		if (this.supported) this.activity.enterPictureInPictureMode(this.parameters(width, height).build());
	}

	/** Sets whether leaving the app opens the small window, which needs Android 12. */
	enterOnLeave(enabled: boolean, width: number, height: number): void {
		if (!this.supported || android.os.Build.VERSION.SDK_INT < 31) return;
		this.activity.setPictureInPictureParams(this.parameters(width, height).setAutoEnterEnabled(enabled).build());
	}

	close(): void {
		this.enterOnLeave(false, 16, 9);
		this.activity.removeOnPictureInPictureModeChangedListener(this.listener);
	}
}
