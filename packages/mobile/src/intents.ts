import { text } from '@james-pre/locales';
import {
	AndroidApplication,
	Application,
	Utils,
	type AndroidActivityEventData,
	type AndroidActivityNewIntentEventData,
	type AndroidActivityResultEventData,
} from '@nativescript/core';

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

/** Opens an installed app like the launcher does. */
export function openApp(packageName: string): void {
	const context = Utils.android.getApplicationContext();
	const intent = context.getPackageManager().getLaunchIntentForPackage(packageName);
	if (!intent) return;
	context.startActivity(intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
}

let lastRequestCode = 0x0a40;

/** Starts an activity for its result, resolving with the intent it returns, or `null` if the user backs out. */
export async function activityResult(intent: android.content.Intent): Promise<android.content.Intent | null> {
	const activity = Utils.android.getCurrentActivity();
	if (!activity) throw new Error(text('mobile.not_foreground'));

	const requestCode = ++lastRequestCode;
	const { promise, resolve } = Promise.withResolvers<android.content.Intent | null>();

	function onResult(event: AndroidActivityResultEventData): void {
		if (event.requestCode != requestCode) return;
		Application.android.off(AndroidApplication.activityResultEvent, onResult);
		resolve(event.resultCode == android.app.Activity.RESULT_OK ? event.intent : null);
	}

	Application.android.on(AndroidApplication.activityResultEvent, onResult);
	activity.startActivityForResult(intent, requestCode);
	return await promise;
}
