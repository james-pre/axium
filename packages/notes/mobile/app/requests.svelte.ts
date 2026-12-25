import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { takeShared, type SharedContent } from '@axium/mobile/sharing';

/** What was asked for from outside the app, such as with a link, widget or shortcut */
export const requested = $state<{ noteId: string | null; isNew: boolean; shared: SharedContent | null }>({
	noteId: null,
	isNew: false,
	shared: null,
});

onIntent(intent => {
	const shared = takeShared(intent);
	if (shared) {
		requested.shared = shared;
		return;
	}

	const [, plugin, noteId] = intent.getData()?.getPath()?.split('/') ?? [];
	const isNew = intent.getAction() == newAction;
	if (!isNew && (plugin != 'notes' || !noteId)) return;

	requested.noteId = noteId || null;
	requested.isNew = isNew;
	finishIntent(intent);
});
