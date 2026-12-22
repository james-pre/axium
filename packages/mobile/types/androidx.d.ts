declare namespace androidx.core.content {
	namespace IntentCompat {
		function getParcelableExtra<T>(intent: android.content.Intent, name: string, type: java.lang.Class<T>): T | null;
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
	}
}
