import type { SyncStore } from '@axium/client/sync';
import { text } from '@james-pre/locales';
import { Application, ApplicationSettings, Utils } from '@nativescript/core';
import { accountChangedAction, accountInfo, currentAccount, loadAccount, type AccountInfo } from './account';
import { pullInBackground, pullRegularly, sendLater, stopPullingRegularly } from './backgroundSync';
import { stringArray } from './native';
import { launchIntent } from './notifications';
import { actionExtra, collections, messageViews, remoteViews, resource, valueExtra, widgetColors, type WidgetColors } from './widgetViews';

export * from './widgetViews';

/** A widget on the home screen */
export interface Widget {
	id: number;
	/** In device-independent pixels */
	width: number;
	/** In device-independent pixels */
	height: number;
	account: AccountInfo;
	/** The ID of what the user chose to show, if they did */
	choice: string | null;
	colors: WidgetColors;
}

export interface WidgetChoices {
	title: string;
	choices: { id: string; name: string }[];
	/** The ID of what is shown until the user chooses something */
	initial: string;
}

export interface WidgetDefinition {
	/** The class of the widget's receiver in the manifest */
	provider: string;
	/** Opens what the widget shows, so it updates along with it */
	sync?(this: void, account: AccountInfo): SyncStore;
	render(this: void, widget: Widget): android.widget.RemoteViews;
	/** When the widget changes without anything else happening. All widgets are also updated at the start of each day. */
	nextChange?(this: void, account: AccountInfo): Temporal.Instant | null;
	/** What the user can choose to show */
	choices?(this: void, account: AccountInfo): WidgetChoices;
	/** What can be done from the widget, by name */
	actions?: Record<string, (account: AccountInfo, value: string) => Promise<void>>;
}

const definitions = new Map<string, WidgetDefinition>();

/** Asks this app to update its widgets */
const updateAction = 'app.axium.WIDGET_UPDATE';

const choicePrefix = 'widget.choice.';

function context(): android.content.Context {
	return Utils.android.getApplicationContext();
}

function manager(): android.appwidget.AppWidgetManager {
	return android.appwidget.AppWidgetManager.getInstance(context());
}

function component({ provider }: WidgetDefinition): android.content.ComponentName {
	return new android.content.ComponentName(context(), provider);
}

function widgetIds(definition: WidgetDefinition): number[] {
	return Array.from(manager().getAppWidgetIds(component(definition)) ?? []);
}

function definitionOf(widgetId: number): WidgetDefinition | undefined {
	return definitions.get(manager().getAppWidgetInfo(widgetId)?.provider.getClassName());
}

const followed = new WeakSet<SyncStore>();

/** Updates the widgets whenever a store changes. */
function follow(store: SyncStore): void {
	if (followed.has(store)) return;
	followed.add(store);
	store.onChange(updateSoon);
}

function contentOf(definition: WidgetDefinition, id: number): android.widget.RemoteViews {
	const account = currentAccount();
	const colors = widgetColors();
	if (!account) return messageViews(text('mobile.widget.signed_out'), colors);

	const info = accountInfo(account);
	const store = definition.sync?.(info);
	if (store) {
		follow(store);
		if (!store.ready) {
			pullInBackground();
			return messageViews(text('mobile.widget.not_ready'), colors);
		}
	}

	const { OPTION_APPWIDGET_MAX_HEIGHT, OPTION_APPWIDGET_MIN_WIDTH } = android.appwidget.AppWidgetManager;
	const options = manager().getAppWidgetOptions(id);
	return definition.render({
		id,
		width: options.getInt(OPTION_APPWIDGET_MIN_WIDTH),
		height: options.getInt(OPTION_APPWIDGET_MAX_HEIGHT),
		account: info,
		choice: ApplicationSettings.getString(choicePrefix + id) || null,
		colors,
	});
}

function render(definition: WidgetDefinition, id: number): void {
	try {
		manager().updateAppWidget(id, contentOf(definition, id));
		if (collections.has(id)) manager().notifyAppWidgetViewDataChanged(id, resource('id', 'widget_list'));
	} catch (error) {
		console.error('Could not update a widget:', error);
	}
}

/** Sets an alarm for the next time the widgets change on their own, which waits until the device is awake. */
function scheduleUpdate(shown: WidgetDefinition[]): void {
	const { AlarmManager, PendingIntent } = android.app;
	const intent = new android.content.Intent(updateAction).setComponent(component(shown[0]));
	const pending = PendingIntent.getBroadcast(context(), 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
	const account = currentAccount();
	const info = account && accountInfo(account);
	const times = [
		Temporal.Now.plainDateISO().add({ days: 1 }).toZonedDateTime(Temporal.Now.timeZoneId()).epochMilliseconds,
		...shown.flatMap(definition => (info && definition.nextChange?.(info)?.epochMilliseconds) || []),
	];
	const alarms = context().getSystemService(AlarmManager.class) as android.app.AlarmManager;
	alarms.set(AlarmManager.RTC, Math.min(...times), pending);
}

let updating: ReturnType<typeof setTimeout> | undefined;

/** Whether the app covers the home screen */
let isOpen = false;

/** Whether the widgets have to be updated when the app closes */
let isStale = false;

/** Updates all of the app's widgets. */
export function updateWidgets(): void {
	clearTimeout(updating);
	updating = undefined;
	isStale = false;

	const shown = [...definitions.values()].filter(definition => {
		const ids = widgetIds(definition);
		for (const id of ids) render(definition, id);
		return ids.length;
	});
	if (shown.length) scheduleUpdate(shown);
	if (shown.some(definition => definition.sync)) pullRegularly();
}

/** How long to wait for more changes before updating the widgets */
const updateDelay = Temporal.Duration.from({ milliseconds: 200 });

/** Updates the widgets after a moment, or once the user can see them again. */
export function updateSoon(): void {
	if (isOpen) isStale = true;
	else updating ??= setTimeout(updateWidgets, updateDelay.total('milliseconds'));
}

/** Provides a widget, which has to happen whenever the app starts. */
export function defineWidget(definition: WidgetDefinition): void {
	if (!definitions.size) {
		Application.on(Application.resumeEvent, () => {
			isOpen = isStale = true;
			clearTimeout(updating);
			updating = undefined;
		});
		Application.on(Application.suspendEvent, () => {
			isOpen = false;
			if (isStale) updateWidgets();
		});
	}
	definitions.set(definition.provider, definition);
	updateSoon();
}

function forget(ids: number[]): void {
	for (const id of ids) {
		ApplicationSettings.remove(choicePrefix + id);
		collections.delete(id);
	}
}

/** Keeps what the user chose for widgets that were restored from a backup, which gives them other IDs. */
function restore(oldIds: number[], ids: number[]): void {
	const choices = oldIds.map(id => ApplicationSettings.getString(choicePrefix + id));
	forget(oldIds);
	for (const [index, choice] of choices.entries()) if (choice) ApplicationSettings.setString(choicePrefix + ids[index], choice);
}

/** Handles a broadcast to the receiver of a widget. */
export function receiveWidgetBroadcast(intent: android.content.Intent): void {
	const {
		ACTION_APPWIDGET_DELETED,
		ACTION_APPWIDGET_DISABLED,
		ACTION_APPWIDGET_RESTORED,
		EXTRA_APPWIDGET_ID,
		EXTRA_APPWIDGET_IDS,
		EXTRA_APPWIDGET_OLD_IDS,
	} = android.appwidget.AppWidgetManager;
	const idsIn = (name: string) => Array.from(intent.getIntArrayExtra(name) ?? []);

	switch (intent.getAction()) {
		case ACTION_APPWIDGET_DELETED:
			return forget([intent.getIntExtra(EXTRA_APPWIDGET_ID, 0)]);
		case ACTION_APPWIDGET_DISABLED:
			if (![...definitions.values()].some(definition => widgetIds(definition).length)) stopPullingRegularly();
			return;
		case ACTION_APPWIDGET_RESTORED:
			restore(idsIn(EXTRA_APPWIDGET_OLD_IDS), idsIn(EXTRA_APPWIDGET_IDS));
			break;
		case accountChangedAction:
			loadAccount();
	}
	updateWidgets();
}

/** Receives everything about an app's widget. Apps with more widgets need another class for each. */
@NativeClass()
@JavaProxy('app.axium.WidgetProvider')
export class WidgetProvider extends android.appwidget.AppWidgetProvider {
	onReceive(_context: android.content.Context, intent: android.content.Intent): void {
		receiveWidgetBroadcast(intent);
	}
}

async function runAction(name: string, value: string): Promise<void> {
	const account = currentAccount();
	const action = [...definitions.values()].map(definition => definition.actions?.[name]).find(action => action);
	if (!account || !action) return;
	await action(accountInfo(account), value);
	sendLater();
}

/** Opens or changes what was tapped in a widget's list, where Android only allows a single activity for both. */
@NativeClass()
@JavaProxy('app.axium.WidgetActionActivity')
export class WidgetActionActivity extends android.app.Activity {
	onCreate(savedInstanceState: android.os.Bundle | null): void {
		super.onCreate(savedInstanceState);
		const intent = this.getIntent();
		const action = intent.getStringExtra(actionExtra);
		if (action) {
			runAction(action, intent.getStringExtra(valueExtra) ?? '').catch(error =>
				console.error('Could not change something from a widget:', error)
			);
		} else this.startActivity(launchIntent(undefined).setData(intent.getData()));
		this.finish();
	}
}

/** Lets the user choose what a widget shows, when they add it and when they change it later. */
@NativeClass()
@JavaProxy('app.axium.WidgetSettingsActivity')
export class WidgetSettingsActivity extends androidx.appcompat.app.AppCompatActivity {
	onCreate(savedInstanceState: android.os.Bundle | null): void {
		super.onCreate(savedInstanceState);
		const { EXTRA_APPWIDGET_ID } = android.appwidget.AppWidgetManager;
		const id = this.getIntent().getIntExtra(EXTRA_APPWIDGET_ID, 0);
		const definition = definitionOf(id);
		const account = currentAccount();
		const offered = account && definition?.choices?.(accountInfo(account));

		const finish = () => {
			this.setResult(android.app.Activity.RESULT_OK, new android.content.Intent().putExtra(EXTRA_APPWIDGET_ID, id));
			if (definition) render(definition, id);
			this.finish();
		};
		if (!offered || offered.choices.length < 2) return finish();

		const { title, choices, initial } = offered;
		const chosen = ApplicationSettings.getString(choicePrefix + id, initial);
		new com.google.android.material.dialog.MaterialAlertDialogBuilder(this as android.content.Context)
			.setTitle(title)
			.setSingleChoiceItems(
				stringArray(choices.map(choice => choice.name)),
				choices.findIndex(choice => choice.id == chosen),
				new android.content.DialogInterface.OnClickListener({
					onClick(dialog, index) {
						ApplicationSettings.setString(choicePrefix + id, choices[index].id);
						dialog.dismiss();
					},
				})
			)
			.setOnDismissListener(new android.content.DialogInterface.OnDismissListener({ onDismiss: finish }))
			.show();
	}
}

/** Gives Android 11 and earlier the rows of a widget's list. */
@NativeClass()
@JavaProxy('app.axium.WidgetRowsService')
export class WidgetRowsService extends android.widget.RemoteViewsService {
	onGetViewFactory(intent: android.content.Intent): android.widget.RemoteViewsService.RemoteViewsFactory {
		const id = Number(intent.getData()!.getSchemeSpecificPart());
		let rows: android.widget.RemoteViews[] = [];

		return new android.widget.RemoteViewsService.RemoteViewsFactory({
			onCreate() {},
			onDestroy() {},
			onDataSetChanged() {
				const definition = definitionOf(id);
				if (!collections.has(id) && definition) contentOf(definition, id);
				rows = collections.get(id) ?? [];
			},
			getCount: () => rows.length,
			getViewAt: position => rows[position] ?? remoteViews('heading'),
			getLoadingView: () => remoteViews('heading'),
			getViewTypeCount: () => 4,
			getItemId: position => position,
			hasStableIds: () => false,
		});
	}
}
