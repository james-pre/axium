import themes from '@axium/client/themes' with { type: 'json' };
import { Color, Utils } from '@nativescript/core';
import { theme } from './account';
import { launchIntent, requestCode } from './notifications';
import type { Widget } from './widgets';

/** The colors of the user's theme, for views outside of the app */
export interface WidgetColors {
	background: Color;
	text: Color;
	subtle: Color;
	/** For titles and icons */
	strong: Color;
	/** Behind buttons */
	button: Color;
	error: Color;
}

/** Mixes the theme's colors the same way as `@axium/client/theme.css`. */
export function widgetColors(): WidgetColors {
	const variables: Record<string, string> = themes[theme as keyof typeof themes] ?? {};
	const read = (name: string, initial: number) => parseFloat(variables[name] ?? String(initial));
	const hue = read('hue', 240),
		foreground = read('fg-light', 73),
		background = read('bg-light', 13.3),
		step = read('light-step', 6.6);
	const mix = (hue: number, saturation: number, lightness: number) => new Color(`hsl(${hue}, ${saturation}%, ${lightness}%)`);

	return {
		background: mix(0, 0, background),
		text: mix(0, 0, foreground),
		subtle: mix(hue, 5, foreground - step * 2),
		strong: mix(hue, 25, foreground - step),
		button: mix(hue, 15, background + step * 2),
		error: mix(0, 50, foreground - step),
	};
}

const resources = new Map<string, number>();

/** The ID of one of the app's resources */
export function resource(type: 'layout' | 'id' | 'drawable', name: string): number {
	const key = type + '/' + name;
	const known = resources.get(key);
	if (known) return known;
	const context = Utils.android.getApplicationContext();
	const id = context.getResources().getIdentifier(name, type, context.getPackageName());
	if (!id) throw new Error('Missing resource: ' + key);
	resources.set(key, id);
	return id;
}

const viewId = (name: string) => resource('id', 'widget_' + name);

export function remoteViews(layout: string): android.widget.RemoteViews {
	return new android.widget.RemoteViews(Utils.android.getApplicationContext().getPackageName(), resource('layout', 'widget_' + layout));
}

/** Whether this version of Android takes the rows of a list along with the widget, and lets widgets have checkboxes */
const isModern = android.os.Build.VERSION.SDK_INT >= 31;

export function setText(views: android.widget.RemoteViews, name: string, value: string | null | undefined, color: Color): void {
	const id = viewId(name);
	views.setViewVisibility(id, value ? android.view.View.VISIBLE : android.view.View.GONE);
	if (!value) return;
	views.setTextViewText(id, value);
	views.setTextColor(id, color.android);
}

export function setTint(views: android.widget.RemoteViews, name: string, color: Color): void {
	views.setInt(viewId(name), 'setColorFilter', color.android);
}

/** Colors what is behind a view, or shows nothing there. */
export function setBackground(views: android.widget.RemoteViews, name: string, color: Color | null): void {
	const id = viewId(name);
	if (!color) views.setInt(id, 'setBackgroundResource', 0);
	else if (isModern) views.setColorStateList(id, 'setBackgroundTintList', android.content.res.ColorStateList.valueOf(color.android));
	else views.setInt(id, 'setBackgroundColor', color.android);
}

/** Puts views in a layout in place of what is in it. */
export function setContent(views: android.widget.RemoteViews, name: string, content: android.widget.RemoteViews[]): void {
	const id = viewId(name);
	views.removeAllViews(id);
	for (const child of content) views.addView(id, child);
}

export function setVisible(views: android.widget.RemoteViews, name: string, isVisible: boolean): void {
	views.setViewVisibility(viewId(name), isVisible ? android.view.View.VISIBLE : android.view.View.GONE);
}

export function setClick(views: android.widget.RemoteViews, name: string, intent: android.content.Intent): void {
	const context = Utils.android.getApplicationContext();
	const { FLAG_IMMUTABLE, FLAG_UPDATE_CURRENT } = android.app.PendingIntent;
	const code = requestCode(JSON.stringify([intent.toUri(android.content.Intent.URI_INTENT_SCHEME)]));
	views.setOnClickPendingIntent(
		viewId(name),
		android.app.PendingIntent.getActivity(context, code, intent, FLAG_IMMUTABLE | FLAG_UPDATE_CURRENT)
	);
}

/** Something in a list that can be checked off without opening the app */
export interface RowCheck {
	isChecked: boolean;
	/** The name of one of the widget's actions, which gets `value` */
	action: string;
	value: string;
}

export interface WidgetRow {
	/** Stays the same for as long as the row is about the same thing */
	key: string;
	title: string;
	/** A second line */
	detail?: string | null;
	/** Shown at the end of the first line, such as a time */
	trailing?: string;
	/** How many levels the row is inside of another one */
	depth?: number;
	/** How many lines the title and detail can have, which is 1 by default */
	titleLines?: number;
	detailLines?: number;
	isBold?: boolean;
	/** Whether the detail is about something late or wrong */
	isUrgent?: boolean;
	/** The color of a bar at the start */
	color?: Color;
	/** The path of a picture at the start */
	picture?: string | null;
	/** How far along something is, from 0 to 1 */
	progress?: number | null;
	check?: RowCheck;
	/** What to open in the app, as a path on the server */
	url: string;
}

/** Text that starts a group of rows */
export interface WidgetHeading {
	key: string;
	heading: string;
	isStrong?: boolean;
	url: string;
}

export interface ListContent {
	title: string;
	/** What the title opens in the app, as a path on the server */
	url: string;
	/** A button for something new */
	add?: { label: string; icon?: 'plus' | 'pen'; intent: android.content.Intent };
	rows: (WidgetRow | WidgetHeading)[];
	/** Shown when there are no rows */
	empty: string;
}

/** Android limits how much memory a widget takes */
const maxRows = 50;

export const actionExtra = 'action';
export const valueExtra = 'value';

/** What to add to a list's intent to open something in the app */
function opening(url: string): android.content.Intent {
	return new android.content.Intent().setData(launchIntent(url).getData());
}

function headingViews({ heading, isStrong, url }: WidgetHeading, colors: WidgetColors): android.widget.RemoteViews {
	const views = remoteViews('heading');
	setText(views, 'heading', heading, isStrong ? colors.strong : colors.subtle);
	views.setOnClickFillInIntent(viewId('heading'), opening(url));
	return views;
}

function setCheck(views: android.widget.RemoteViews, { isChecked, action, value }: RowCheck, title: string, colors: WidgetColors): void {
	const id = viewId('check');
	const intent = new android.content.Intent().putExtra(actionExtra, action).putExtra(valueExtra, value);
	views.setContentDescription(id, title);

	if (!isModern) {
		views.setImageViewResource(id, resource('drawable', isChecked ? 'widget_circle_check' : 'widget_circle'));
		setTint(views, 'check', isChecked ? colors.strong : colors.text);
		views.setOnClickFillInIntent(id, intent);
		return;
	}

	views.setCompoundButtonChecked(id, isChecked);
	views.setColorStateList(id, 'setButtonTintList', android.content.res.ColorStateList.valueOf(colors.strong.android));
	views.setOnCheckedChangeResponse(id, android.widget.RemoteViews.RemoteResponse.fromFillInIntent(intent));
}

/** The size of pictures in rows, in device-independent pixels */
const pictureSize = { width: 48, height: 72 };

function setPicture(views: android.widget.RemoteViews, filePath: string): void {
	const { toDevicePixels } = Utils.layout;
	const bitmap = android.graphics.BitmapFactory.decodeFile(filePath);
	if (!bitmap) return;
	const [width, height] = [toDevicePixels(pictureSize.width), toDevicePixels(pictureSize.height)];
	views.setImageViewBitmap(viewId('row_picture'), android.graphics.Bitmap.createScaledBitmap(bitmap, width, height, true));
	setVisible(views, 'row_picture', true);
}

function setProgress(views: android.widget.RemoteViews, progress: number, colors: WidgetColors): void {
	const id = viewId('row_progress');
	views.setProgressBar(id, 100, Math.round(progress * 100), false);
	if (!isModern) return;
	views.setColorStateList(id, 'setProgressTintList', android.content.res.ColorStateList.valueOf(colors.strong.android));
	views.setColorStateList(id, 'setProgressBackgroundTintList', android.content.res.ColorStateList.valueOf(colors.button.android));
}

/** How far rows are moved for each level, in device-independent pixels */
const indent = 24;

function rowViews(row: WidgetRow, colors: WidgetColors): android.widget.RemoteViews {
	const views = remoteViews(row.check ? 'check_row' : 'row');
	setText(views, row.isBold ? 'row_title_bold' : 'row_title', row.title, colors.text);
	setVisible(views, row.isBold ? 'row_title' : 'row_title_bold', false);
	views.setInt(viewId(row.isBold ? 'row_title_bold' : 'row_title'), 'setMaxLines', row.titleLines ?? 1);
	views.setInt(viewId('row_detail'), 'setMaxLines', row.detailLines ?? 1);
	setText(views, 'row_detail', row.detail, row.isUrgent ? colors.error : colors.subtle);
	setText(views, 'row_trailing', row.trailing, row.isBold ? colors.strong : colors.subtle);
	if (row.check) setCheck(views, row.check, row.title, colors);
	else {
		setVisible(views, 'row_color', !!row.color);
		if (row.color) setTint(views, 'row_color', row.color);
		if (row.picture) setPicture(views, row.picture);
		setVisible(views, 'row_progress', !!row.progress);
		if (row.progress) setProgress(views, row.progress, colors);
	}
	if (row.depth) views.setViewPadding(viewId('row_indent'), Utils.layout.toDevicePixels(row.depth * indent), 0, 0, 0);
	views.setOnClickFillInIntent(viewId('row'), opening(row.url));
	return views;
}

/** The rows of each widget on versions of Android that ask for them separately */
export const collections = new Map<number, android.widget.RemoteViews[]>();

function setRows(views: android.widget.RemoteViews, widget: Widget, rows: ListContent['rows']): void {
	const shown = rows.slice(0, maxRows).map(row => ({
		id: requestCode(row.key),
		views: 'heading' in row ? headingViews(row, widget.colors) : rowViews(row, widget.colors),
	}));

	if (!isModern) {
		collections.set(
			widget.id,
			shown.map(row => row.views)
		);
		const context = Utils.android.getApplicationContext();
		const intent = new android.content.Intent().setClassName(context, 'app.axium.WidgetRowsService');
		intent.setData(android.net.Uri.fromParts('widget', String(widget.id), null!));
		views.setRemoteAdapter(viewId('list'), intent);
		return;
	}

	const items = new android.widget.RemoteViews.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(4);
	for (const row of shown) items.addItem(row.id, row.views);
	views.setRemoteAdapter(viewId('list'), items.build());
}

/** What tapping a row does, which has to be the same activity for every row and the checkboxes in them */
function rowIntent(widget: Widget, hasChecks: boolean): android.app.PendingIntent {
	const context = Utils.android.getApplicationContext();
	// `FLAG_MUTABLE` is undefined before Android 12
	// oxlint-disable-next-line typescript/no-useless-default-assignment
	const { FLAG_MUTABLE = 0, FLAG_UPDATE_CURRENT } = android.app.PendingIntent;
	const intent = hasChecks
		? new android.content.Intent().setClassName(context, 'app.axium.WidgetActionActivity')
		: launchIntent(undefined);
	return android.app.PendingIntent.getActivity(context, widget.id, intent, FLAG_MUTABLE | FLAG_UPDATE_CURRENT);
}

/** A widget with a title, a button and a list that scrolls */
export function listViews(widget: Widget, { title, url, add, rows, empty }: ListContent): android.widget.RemoteViews {
	const { colors } = widget;
	const views = remoteViews('list');
	setTint(views, 'background', colors.background);

	setText(views, 'title', title, colors.strong);
	setClick(views, 'title', launchIntent(url));

	setVisible(views, 'add', !!add);
	if (add) {
		setTint(views, 'add_background', colors.button);
		setTint(views, 'add_icon', colors.strong);
		views.setImageViewResource(viewId('add_icon'), resource('drawable', 'widget_' + (add.icon ?? 'plus')));
		views.setContentDescription(viewId('add'), add.label);
		setClick(views, 'add', add.intent);
	}

	setVisible(views, 'list', !!rows.length);
	setText(views, 'message', rows.length ? null : empty, colors.subtle);
	if (!rows.length) setClick(views, 'message', launchIntent(url));

	views.setPendingIntentTemplate(
		viewId('list'),
		rowIntent(
			widget,
			rows.some(row => 'check' in row && row.check)
		)
	);
	setRows(views, widget, rows);
	return views;
}

/** A widget with only a message, which opens the app */
export function messageViews(message: string, colors: WidgetColors): android.widget.RemoteViews {
	const views = remoteViews('list');
	setTint(views, 'background', colors.background);
	for (const name of ['title', 'add', 'list']) setVisible(views, name, false);
	setText(views, 'message', message, colors.text);
	setClick(views, 'message', launchIntent(undefined));
	return views;
}
