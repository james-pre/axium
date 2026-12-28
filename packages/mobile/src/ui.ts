import type { IconName } from '@axium/client/icons';
import { text } from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import {
	Application,
	Utils,
	type AndroidActivityBackPressedEventData,
	type EventData,
	type ListView,
	type TextField,
	type TextView,
	type View,
} from '@nativescript/core';
import Confirm from '../lib/Confirm.svelte';
import Menu from '../lib/Menu.svelte';
import Prompt from '../lib/Prompt.svelte';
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

/** Focuses a text field when it loads, with the cursor at the end of its text. */
export function focusField(event: EventData): void {
	const field = event.object as TextField | TextView;
	setTimeout(() => {
		field.focus();
		field.android?.setSelection(field.text?.length ?? 0);
	});
}

const backHandlers: (() => boolean)[] = [];

Application.android.on(Application.android.activityBackPressedEvent, (event: AndroidActivityBackPressedEventData) => {
	if (event.object !== Application) return;
	if (backHandlers.toReversed().some(handler => handler())) event.cancel = true;
});

/**
 * Runs `handler` when the user presses back outside of a dialog.
 * The latest handlers run first, until one handles the press by returning `true`.
 * @returns a function that stops listening
 */
export function onBack(handler: () => boolean): () => void {
	backHandlers.push(handler);
	return () => backHandlers.splice(backHandlers.lastIndexOf(handler), 1);
}

/** Opens a link in the app the user has for it. */
export function openLink(link: string): void {
	if (!Utils.openUrl(link)) throw new Error(text('mobile.no_app'));
}

/** Lets the last items of a list scroll clear of a `FloatingButton`, for use when the list loads. */
export function clearFloatingButton(event: EventData): void {
	const list = (event.object as ListView).android as android.widget.ListView;
	list.setClipToPadding(false);
	list.setPadding(0, 0, 0, Utils.layout.toDevicePixels(96));
}

export type PromptOptions = Pick<
	svelteNative.JSX.IntrinsicElements['textField'],
	'keyboardType' | 'autocapitalizationType' | 'autocorrect'
>;

/** Asks the user for text in a sheet, resolving with `null` if they cancel. */
export async function promptText(
	title: string,
	initial: string = '',
	submitText: string = text('generic.change'),
	options: PromptOptions = {}
): Promise<string | null> {
	const result = await showModal<string | null, object>({
		page: Prompt,
		props: { title, initial, submitText, options },
		fullscreen: false,
		animated: false,
	});
	return result ?? null;
}

/** Asks the user to confirm an action labelled `confirmText`, which is destructive unless `danger` is false. */
export async function confirmAction(message: string, confirmText: string, danger: boolean = true): Promise<boolean> {
	const confirmed = await showModal<boolean, object>({
		page: Confirm,
		props: { message, confirmText, danger },
		fullscreen: false,
	});
	return !!confirmed;
}

/** Shows a message that is too long for a toast, until the user closes it. */
export async function showMessage(message: string): Promise<void> {
	await showModal<boolean, object>({ page: Confirm, props: { message }, fullscreen: false });
}

/** The window of the dialog that shows a modal page, given the page's root view */
export function modalWindow(view: View): android.view.Window | undefined {
	return view._dialogFragment?.getDialog()?.getWindow() ?? undefined;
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
	icon?: IconName;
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

function fragmentManager(): androidx.fragment.app.FragmentManager {
	return (currentActivity() as androidx.fragment.app.FragmentActivity).getSupportFragmentManager();
}

/** Midnight UTC of `date` as epoch milliseconds, which is how the Material date picker represents days. */
function utcMilliseconds(date: Temporal.PlainDate): number {
	return date.toZonedDateTime('UTC').epochMilliseconds;
}

export interface DateBounds {
	minimum?: Temporal.PlainDate | null;
	maximum?: Temporal.PlainDate | null;
}

function calendarConstraints(initial: Temporal.PlainDate, bounds: DateBounds) {
	const { CalendarConstraints, CompositeDateValidator, DateValidatorPointBackward, DateValidatorPointForward } =
		com.google.android.material.datepicker;

	const builder = new CalendarConstraints.Builder().setOpenAt(utcMilliseconds(initial));
	const validators = new java.util.ArrayList<com.google.android.material.datepicker.DateValidator>();

	if (bounds.minimum) {
		builder.setStart(utcMilliseconds(bounds.minimum));
		validators.add(DateValidatorPointForward.from(utcMilliseconds(bounds.minimum)));
	}

	if (bounds.maximum) {
		builder.setEnd(utcMilliseconds(bounds.maximum));
		validators.add(DateValidatorPointBackward.before(utcMilliseconds(bounds.maximum)));
	}

	return builder.setValidator(CompositeDateValidator.allOf(validators)).build();
}

/** Lets the user pick a day with the Material date picker, resolving with `null` if they cancel. */
export async function pickDate(
	initial: Temporal.PlainDate = Temporal.Now.plainDateISO(),
	bounds: DateBounds = {}
): Promise<Temporal.PlainDate | null> {
	const { MaterialDatePicker, MaterialPickerOnPositiveButtonClickListener } = com.google.android.material.datepicker;
	const { promise, resolve } = Promise.withResolvers<Temporal.PlainDate | null>();

	const picker = MaterialDatePicker.Builder.datePicker()
		.setSelection(java.lang.Long.valueOf(utcMilliseconds(initial)))
		.setCalendarConstraints(calendarConstraints(initial, bounds))
		.build();

	picker.addOnPositiveButtonClickListener(
		new MaterialPickerOnPositiveButtonClickListener<java.lang.Long>({
			onPositiveButtonClick(selection) {
				resolve(Temporal.Instant.fromEpochMilliseconds(Number(selection)).toZonedDateTimeISO('UTC').toPlainDate());
			},
		})
	);
	picker.addOnDismissListener(
		new android.content.DialogInterface.OnDismissListener({
			onDismiss() {
				resolve(null);
			},
		})
	);
	picker.show(fragmentManager(), null);
	return await promise;
}

/**
 * Shows the Material clock picker, resolving with `null` if the user cancels.
 * With `noTime`, its cancel button is labelled `noTime` and resolves with `'none'`.
 */
async function clockPicker(initial: Temporal.PlainTime, noTime?: string): Promise<Temporal.PlainTime | 'none' | null> {
	const { MaterialTimePicker, TimeFormat } = com.google.android.material.timepicker;
	const { promise, resolve } = Promise.withResolvers<Temporal.PlainTime | 'none' | null>();
	const is24Hour = android.text.format.DateFormat.is24HourFormat(currentActivity() as android.content.Context);

	const builder = new MaterialTimePicker.Builder()
		.setTimeFormat(is24Hour ? TimeFormat.CLOCK_24H : TimeFormat.CLOCK_12H)
		.setHour(initial.hour)
		.setMinute(initial.minute);
	if (noTime) builder.setNegativeButtonText(noTime);
	const picker = builder.build();

	picker.addOnPositiveButtonClickListener(
		new android.view.View.OnClickListener({
			onClick() {
				resolve(Temporal.PlainTime.from({ hour: picker.getHour(), minute: picker.getMinute() }));
			},
		})
	);
	if (noTime)
		picker.addOnNegativeButtonClickListener(
			new android.view.View.OnClickListener({
				onClick() {
					resolve('none');
				},
			})
		);
	picker.addOnDismissListener(
		new android.content.DialogInterface.OnDismissListener({
			onDismiss() {
				resolve(null);
			},
		})
	);
	picker.show(fragmentManager(), null);
	return await promise;
}

function now(): Temporal.PlainTime {
	return Temporal.Now.plainTimeISO().round('minute');
}

/** Lets the user pick a time of day with the Material clock picker, resolving with `null` if they cancel. */
export async function pickTime(initial: Temporal.PlainTime = now()): Promise<Temporal.PlainTime | null> {
	const time = await clockPicker(initial);
	return time instanceof Temporal.PlainTime ? time : null;
}

/** Lets the user pick a day and then a time, resolving with `null` if they cancel either. */
export async function pickDateTime(initial?: Temporal.PlainDateTime, bounds: DateBounds = {}): Promise<Temporal.PlainDateTime | null> {
	const date = await pickDate(initial?.toPlainDate(), bounds);
	if (!date) return null;
	const time = await pickTime(initial?.toPlainTime());
	return time && date.toPlainDateTime(time);
}

export interface DateAndTime {
	date: Temporal.PlainDate;
	time: Temporal.PlainTime | null;
}

/**
 * Lets the user pick a day and then either a time or no time with a button labelled `noTime`.
 * Resolves with `null` if they cancel either.
 */
export async function pickDateAndTime(
	initial: { date?: Temporal.PlainDate | null; time?: Temporal.PlainTime | null },
	noTime: string
): Promise<DateAndTime | null> {
	const date = await pickDate(initial.date ?? undefined);
	if (!date) return null;
	const time = await clockPicker(initial.time ?? now(), noTime);
	if (!time) return null;
	return { date, time: time instanceof Temporal.PlainTime ? time : null };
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

export function copyText(value: string): void {
	Utils.copyToClipboard(value);
	toast(text('mobile.copied'));
}
