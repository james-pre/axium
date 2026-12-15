import { text } from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import { Dialogs, Utils } from '@nativescript/core';
import Menu from '../lib/Menu.svelte';
import type { IconData } from './icons';
import { SignInCancelledError } from './account';

/** Shows a short message at the bottom of the screen. */
export function toast(message: string): void {
	android.widget.Toast.makeText(Utils.android.getApplicationContext(), message, android.widget.Toast.LENGTH_SHORT).show();
}

/** The message to show the user for something that was thrown. */
export function errorMessage(thrown: unknown): string {
	return thrown instanceof Error ? thrown.message : String(thrown);
}

/** Runs `action`, showing what it throws in a toast, except when the user cancelled. */
export async function attempt(action: () => unknown): Promise<void> {
	try {
		await action();
	} catch (thrown) {
		if (thrown instanceof SignInCancelledError) return;
		toast(errorMessage(thrown));
	}
}

/** Asks the user for text, resolving with `null` if they cancel. */
export async function promptText(
	title: string,
	defaultText: string = '',
	okButtonText: string = text('generic.change')
): Promise<string | null> {
	const result = await Dialogs.prompt({ title, defaultText, okButtonText, cancelButtonText: text('generic.cancel') });
	return result.result ? result.text : null;
}

/** Asks the user to confirm an action labelled `okButtonText`. */
export async function confirmAction(message: string, okButtonText: string): Promise<boolean> {
	return !!(await Dialogs.confirm({ message, okButtonText, cancelButtonText: text('generic.cancel') }));
}

/** Whether the user has system animations turned on */
export function animationsEnabled(): boolean {
	const resolver = Utils.android.getApplicationContext().getContentResolver();
	return android.provider.Settings.Global.getFloat(resolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1) != 0;
}

/** Gives a short vibration, following the user's touch feedback settings. */
export function haptic(): void {
	Utils.android
		.getCurrentActivity()
		?.getWindow()
		.getDecorView()
		.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK);
}

export interface MenuItem {
	icon?: IconData;
	text: string;
	danger?: boolean;
	/** Marks the current choice, for menus that pick a value */
	selected?: boolean;
	action(): unknown;
}

/** A non-interactive label, e.g. to describe what the menu acts on */
export interface MenuHeader {
	header: string;
}

export type MenuEntry = MenuItem | MenuHeader | false | null | undefined;

/** Opens a menu sheet from the bottom of the screen and runs the action of the item the user picks. */
export async function showMenu(...entries: MenuEntry[]): Promise<void> {
	const shown = entries.filter(Boolean) as (MenuItem | MenuHeader)[];
	haptic();
	const picked = await showModal<number | undefined, object>({
		page: Menu,
		props: { entries: shown },
		fullscreen: false,
		animated: false,
	});
	if (picked === undefined) return;
	const entry = shown[picked];
	if ('action' in entry) await entry.action();
}

function currentActivity(): android.app.Activity {
	const activity = Utils.android.getCurrentActivity();
	if (!activity) throw new Error(text('mobile.not_foreground'));
	return activity;
}

function epochMilliseconds(date: Temporal.PlainDate): number {
	return date.toZonedDateTime({ timeZone: Temporal.Now.timeZoneId() }).epochMilliseconds;
}

export interface DateBounds {
	minimum?: Temporal.PlainDate | null;
	maximum?: Temporal.PlainDate | null;
}

/** Lets the user pick a day with the system date picker, resolving with `null` if they cancel. */
export async function pickDate(
	initial: Temporal.PlainDate = Temporal.Now.plainDateISO(),
	bounds: DateBounds = {}
): Promise<Temporal.PlainDate | null> {
	const { promise, resolve } = Promise.withResolvers<Temporal.PlainDate | null>();
	const dialog = new android.app.DatePickerDialog(
		currentActivity() as android.content.Context,
		new android.app.DatePickerDialog.OnDateSetListener({
			onDateSet(view, year, month, day) {
				resolve(Temporal.PlainDate.from({ year, month: month + 1, day }));
			},
		}),
		initial.year,
		initial.month - 1,
		initial.day
	);
	if (bounds.minimum) dialog.getDatePicker().setMinDate(epochMilliseconds(bounds.minimum));
	if (bounds.maximum) dialog.getDatePicker().setMaxDate(epochMilliseconds(bounds.maximum));
	dialog.setOnCancelListener(
		new android.content.DialogInterface.OnCancelListener({
			onCancel() {
				resolve(null);
			},
		})
	);
	dialog.show();
	return await promise;
}

/** Lets the user pick a time of day with the system time picker, resolving with `null` if they cancel. */
export async function pickTime(
	initial: Temporal.PlainTime = Temporal.Now.plainTimeISO().round('minute')
): Promise<Temporal.PlainTime | null> {
	const { promise, resolve } = Promise.withResolvers<Temporal.PlainTime | null>();
	const activity = currentActivity();
	const dialog = new android.app.TimePickerDialog(
		activity as android.content.Context,
		new android.app.TimePickerDialog.OnTimeSetListener({
			onTimeSet(view, hour, minute) {
				resolve(Temporal.PlainTime.from({ hour, minute }));
			},
		}),
		initial.hour,
		initial.minute,
		android.text.format.DateFormat.is24HourFormat(activity as android.content.Context)
	);
	dialog.setOnCancelListener(
		new android.content.DialogInterface.OnCancelListener({
			onCancel() {
				resolve(null);
			},
		})
	);
	dialog.show();
	return await promise;
}

/** Lets the user pick a day and then a time, resolving with `null` if they cancel either. */
export async function pickDateTime(initial?: Temporal.PlainDateTime, bounds: DateBounds = {}): Promise<Temporal.PlainDateTime | null> {
	const date = await pickDate(initial?.toPlainDate(), bounds);
	if (!date) return null;
	const time = await pickTime(initial?.toPlainTime());
	return time && date.toPlainDateTime(time);
}

/** Opens the system share sheet with `content` as plain text. */
export function shareText(content: string, title: string): void {
	const intent = new android.content.Intent(android.content.Intent.ACTION_SEND)
		.setType('text/plain')
		.putExtra(android.content.Intent.EXTRA_TEXT, content)
		.putExtra(android.content.Intent.EXTRA_TITLE, title);
	const chooser = android.content.Intent.createChooser(intent, title).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
	Utils.android.getApplicationContext().startActivity(chooser);
}
