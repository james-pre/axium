declare namespace androidx.core.content {
	namespace IntentCompat {
		function getParcelableExtra<T>(intent: android.content.Intent, name: string, type: java.lang.Class<T>): T | null;
	}
}

declare namespace androidx.core.graphics {
	class PathParser {
		static createPathFromPathData(pathData: string): android.graphics.Path;
	}
}
