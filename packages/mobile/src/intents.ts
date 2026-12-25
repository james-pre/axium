import { text } from '@james-pre/locales';
import {
	AndroidApplication,
	Application,
	Utils,
	type AndroidActivityEventData,
	type AndroidActivityNewIntentEventData,
	type AndroidActivityResultEventData,
} from '@nativescript/core';
import { attempt } from './ui';

type Listener = (intent: android.content.Intent) => void;

/** Asks an app to start something new, such as a task, from a widget or app shortcut */
export const newAction = 'app.axium.NEW';

export interface IntentOptions {
	/** Also pass on the intent the app was launched with when Android closed the app in the background and shows it again */
	restored?: boolean;
}

const listeners = new Map<Listener, IntentOptions>();

function receive(intent: android.content.Intent | null, isAgain: boolean = false): void {
	if (!intent) return;
	for (const [listener, { restored }] of listeners) if (restored || !isAgain) void attempt(() => listener(intent));
}

/** Whether Android closed the app in the background and is showing the activity again */
let isRestored = false;

/** NativeScript also reports the intent of an activity as a new one while creating it */
let isCreating = false;

function receiveLaunch({ activity }: AndroidActivityEventData): void {
	if (!('isNativeScriptActivity' in activity)) return;
	isCreating = true;
	const intent = activity.getIntent();
	const isFromHistory = !!(intent.getFlags() & android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY);
	receive(intent, isRestored || isFromHistory);
}

function receiveNew({ intent }: AndroidActivityNewIntentEventData): void {
	if (!isCreating) receive(intent);
}

/** Starts passing the intents the app receives, including the one that launched it, to the `onIntent` listeners. */
export function listenForIntents(): void {
	Utils.android.getApplication().registerActivityLifecycleCallbacks(
		new android.app.Application.ActivityLifecycleCallbacks({
			onActivityPreCreated(_activity: android.app.Activity, state: android.os.Bundle | null) {
				isRestored = !!state;
			},
			onActivityCreated() {},
			onActivityStarted() {
				isCreating = false;
			},
			onActivityResumed() {},
			onActivityPaused() {},
			onActivityStopped() {},
			onActivitySaveInstanceState() {},
			onActivityDestroyed() {},
		})
	);
	Application.android.on(AndroidApplication.activityCreatedEvent, receiveLaunch);
	Application.android.on(AndroidApplication.activityNewIntentEvent, receiveNew);
}

/** Calls `listener` with each intent the app receives, in the order listeners were added. */
export function onIntent(listener: Listener, options: IntentOptions = {}): () => void {
	listeners.set(listener, options);
	return () => listeners.delete(listener);
}

/** Marks an intent as handled, since the activity keeps it and would pass it on again when it is recreated. */
export function finishIntent(intent: android.content.Intent): void {
	intent.setAction(android.content.Intent.ACTION_MAIN);
	intent.setData(null!);
	intent.setClipData(null!);
	intent.replaceExtras(new android.os.Bundle());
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
