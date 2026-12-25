import { pickedFile, type PickedFile } from './files';
import { finishIntent } from './intents';

/** What another app shares with this one */
export interface SharedContent {
	/** A title for the text, such as the name of a shared web page */
	subject: string;
	text: string;
	files: PickedFile[];
}

function sharedFiles(intent: android.content.Intent): PickedFile[] {
	const { ACTION_SEND_MULTIPLE, EXTRA_STREAM } = android.content.Intent;
	const { getParcelableArrayListExtra, getParcelableExtra } = androidx.core.content.IntentCompat;

	if (intent.getAction() == ACTION_SEND_MULTIPLE) {
		const uris = getParcelableArrayListExtra(intent, EXTRA_STREAM, android.net.Uri.class);
		return Array.from({ length: uris?.size() ?? 0 }, (_, i) => pickedFile(uris!.get(i)));
	}

	const uri = getParcelableExtra(intent, EXTRA_STREAM, android.net.Uri.class);
	return uri ? [pickedFile(uri)] : [];
}

/** What another app shares through an intent, or nothing when the intent is for something else. It can only be taken once. */
export function takeShared(intent: android.content.Intent): SharedContent | null {
	const { ACTION_SEND, ACTION_SEND_MULTIPLE, EXTRA_SUBJECT, EXTRA_TEXT, EXTRA_TITLE } = android.content.Intent;
	const action = intent.getAction();
	if (action != ACTION_SEND && action != ACTION_SEND_MULTIPLE) return null;

	const shared = {
		subject: intent.getStringExtra(EXTRA_SUBJECT) ?? intent.getStringExtra(EXTRA_TITLE) ?? '',
		text: intent.getCharSequenceExtra(EXTRA_TEXT)?.toString() ?? '',
		files: sharedFiles(intent),
	};
	finishIntent(intent);
	return shared;
}

/** The file another app wants to open with this one, or nothing when the intent is for something else. It can only be taken once. */
export function takeOpenedFile(intent: android.content.Intent): PickedFile | null {
	const { ACTION_VIEW } = android.content.Intent;
	const { SCHEME_CONTENT, SCHEME_FILE } = android.content.ContentResolver;
	const uri = intent.getData();
	if (intent.getAction() != ACTION_VIEW || !intent.getType() || !uri) return null;
	const scheme = uri.getScheme();
	if (scheme != SCHEME_CONTENT && scheme != SCHEME_FILE) return null;

	const file = pickedFile(uri);
	finishIntent(intent);
	return file;
}
