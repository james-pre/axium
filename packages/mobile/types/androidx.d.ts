declare namespace androidx.core.content {
	namespace IntentCompat {
		function getParcelableExtra<T>(intent: android.content.Intent, name: string, type: java.lang.Class<T>): T | null;
		function getParcelableArrayListExtra<T>(
			intent: android.content.Intent,
			name: string,
			type: java.lang.Class<T>
		): java.util.ArrayList<T> | null;
	}

	class FileProvider extends android.content.ContentProvider {
		static getUriForFile(context: android.content.Context, authority: string, file: java.io.File): android.net.Uri;
	}
}

declare namespace androidx.core.graphics {
	class PathParser {
		static createPathFromPathData(pathData: string): android.graphics.Path;
	}
}

declare namespace androidx.fragment.app {
	interface DialogFragment {
		getDialog(): android.app.Dialog | null;
	}
}

declare namespace androidx.core.view {
	class WindowInsetsControllerCompat {
		constructor(window: android.view.Window, view: android.view.View);
		setAppearanceLightStatusBars(light: boolean): void;
		setAppearanceLightNavigationBars(light: boolean): void;
		static BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE: number;
		setSystemBarsBehavior(behavior: number): void;
		hide(types: number): void;
		show(types: number): void;
	}

	namespace WindowInsetsCompat {
		class Type {
			static systemBars(): number;
		}
	}
}

declare namespace androidx.core.util {
	class Consumer<T> {
		constructor(implementation: { accept(value: T): void });
	}
}

declare namespace androidx.core.app {
	class PictureInPictureModeChangedInfo {
		isInPictureInPictureMode(): boolean;
	}
}

declare namespace androidx.activity {
	class ComponentActivity extends android.app.Activity {
		addOnPictureInPictureModeChangedListener(
			listener: androidx.core.util.Consumer<androidx.core.app.PictureInPictureModeChangedInfo>
		): void;
		removeOnPictureInPictureModeChangedListener(
			listener: androidx.core.util.Consumer<androidx.core.app.PictureInPictureModeChangedInfo>
		): void;
	}
}
