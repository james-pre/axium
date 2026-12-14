declare namespace androidx.core.content {
	namespace IntentCompat {
		function getParcelableExtra<T>(intent: android.content.Intent, name: string, type: java.lang.Class<T>): T | null;
	}
}
