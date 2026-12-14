import { AndroidApplication, Application, type AndroidActivityEventData, type AndroidActivityNewIntentEventData } from '@nativescript/core';

type Listener = (intent: android.content.Intent) => void;

const listeners = new Set<Listener>();

function receive(intent: android.content.Intent | null): void {
	if (!intent) return;
	for (const listener of listeners) listener(intent);
}

/** Starts passing the intents the app receives, including the one that launched it, to the `onIntent` listeners. */
export function listenForIntents(): void {
	Application.android.on(AndroidApplication.activityCreatedEvent, (event: AndroidActivityEventData) =>
		receive(event.activity.getIntent())
	);
	Application.android.on(AndroidApplication.activityNewIntentEvent, (event: AndroidActivityNewIntentEventData) => receive(event.intent));
}

/** Calls `listener` with each intent the app receives, in the order listeners were added. */
export function onIntent(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
