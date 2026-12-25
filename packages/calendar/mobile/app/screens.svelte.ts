import type { EventInitProp } from '@axium/calendar/client';
import { accountType } from '@axium/mobile/account';
import type { PickedFile } from '@axium/mobile/files';
import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { hasPermissions } from '@axium/mobile/permissions';
import { query } from '@axium/mobile/provider';
import { takeOpenedFile, takeShared } from '@axium/mobile/sharing';
import { eventScheme } from './device';

const { CalendarContract } = android.provider;

export type Screen =
	/** `start` is when the shown occurrence starts, in epoch milliseconds */
	| { kind: 'event'; id: string; start?: number }
	/** A new event has no ID. With `occurrence`, only the occurrence with that key is edited. */
	| { kind: 'editor'; id: string | null; initial?: Partial<EventInitProp>; occurrence?: { key: string; start: number } }
	| { kind: 'calendars' }
	/** A new calendar has no ID */
	| { kind: 'calendar'; id: string | null }
	| { kind: 'sharing'; id: string };

/** What covers the calendar, topmost last */
export const screens = $state<Screen[]>([]);

/** What a link or another app asked to show: a day, an event that may not be on this phone yet, or calendar files */
export const requested = $state<{ date: Temporal.PlainDate | null; eventId: string | null; files: PickedFile[] }>({
	date: null,
	eventId: null,
	files: [],
});

function show(screen: Screen): void {
	screens.splice(0, screens.length, screen);
}

function timeExtra(intent: android.content.Intent, name: string): number | null {
	const time = Number(intent.getLongExtra(name, -1));
	return time < 0 ? null : time;
}

/** What another app filled in for a new event */
function initFrom(intent: android.content.Intent): Partial<EventInitProp> {
	const { EXTRA_EVENT_ALL_DAY, EXTRA_EVENT_BEGIN_TIME, EXTRA_EVENT_END_TIME } = CalendarContract;
	const isAllDay = intent.getBooleanExtra(EXTRA_EVENT_ALL_DAY, false);
	const timeZone = Temporal.Now.timeZoneId();
	const begin = timeExtra(intent, EXTRA_EVENT_BEGIN_TIME);
	const end = timeExtra(intent, EXTRA_EVENT_END_TIME);

	const at = (time: number) => {
		const zoned = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timeZone);
		return isAllDay ? zoned.startOfDay() : zoned.round('minute');
	};
	const start = begin === null ? null : at(begin);
	const minimumEnd = start && (isAllDay ? start.add({ days: 1 }) : start);
	const requestedEnd = end === null ? null : at(end);

	return {
		summary: intent.getStringExtra('title') ?? '',
		description: intent.getStringExtra('description'),
		location: intent.getStringExtra('eventLocation'),
		recurrence: intent.getStringExtra('rrule'),
		isAllDay,
		...(start && {
			start,
			end:
				requestedEnd && Temporal.ZonedDateTime.compare(requestedEnd, minimumEnd!) >= 0
					? requestedEnd
					: isAllDay
						? minimumEnd!
						: start.add({ hours: 1 }),
		}),
	};
}

/** The ID on the server of an event in the phone's calendars, if it is from Axium */
function linkedEvent(event: android.net.Uri): string | null {
	if (!hasPermissions(android.Manifest.permission.READ_CALENDAR)) return null;
	return query(event, ['_sync_id'], 'account_type = ?', [accountType], cursor => cursor.getString(0))[0] ?? null;
}

onIntent(intent => {
	const opened = takeOpenedFile(intent);
	const files = opened ? [opened] : takeShared(intent)?.files;
	if (files) {
		screens.splice(0);
		requested.files = files;
		return;
	}

	const { ACTION_EDIT, ACTION_INSERT, ACTION_MAIN, ACTION_VIEW } = android.content.Intent;
	const action = intent.getAction();
	const data = intent.getData();
	const custom = intent.getStringExtra(CalendarContract.EXTRA_CUSTOM_APP_URI);
	const start = timeExtra(intent, CalendarContract.EXTRA_EVENT_BEGIN_TIME) ?? undefined;
	const linked = data?.getPath() == '/calendar' ? data.getQueryParameter('event') : null;

	const day = data?.getPath() == '/calendar' ? data.getQueryParameter('date') : null;

	if (day || action == newAction) {
		screens.splice(0);
		if (day) requested.date = Temporal.PlainDate.from(day);
		if (action == newAction) screens.push({ kind: 'editor', id: null });
		finishIntent(intent);
		return;
	}

	if (linked) {
		const at = data!.getQueryParameter('at');
		show({ kind: 'event', id: linked, start: at ? Number(at) : undefined });
		requested.eventId = linked;
		intent.setData(null!);
		return;
	}

	if (action == CalendarContract.ACTION_HANDLE_CUSTOM_EVENT && custom?.startsWith(eventScheme + ':'))
		show({ kind: 'event', id: custom.slice(eventScheme.length + 1), start });
	else if (action == ACTION_INSERT || (action == ACTION_EDIT && !data)) show({ kind: 'editor', id: null, initial: initFrom(intent) });
	else if ((action == ACTION_VIEW || action == ACTION_EDIT) && data?.getHost() == CalendarContract.AUTHORITY) {
		const [kind, value] = data.getPath()?.split('/').slice(1) ?? [];
		if (kind == 'time') {
			screens.splice(0);
			const time = value ? Temporal.Instant.fromEpochMilliseconds(Number(value)) : Temporal.Now.instant();
			requested.date = time.toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate();
		} else {
			const id = kind == 'events' ? linkedEvent(data) : null;
			if (!id) return;
			show(action == ACTION_EDIT ? { kind: 'editor', id } : { kind: 'event', id, start });
		}
	} else return;

	// The activity keeps its intent, which would run the request again when it is recreated
	intent.setAction(ACTION_MAIN);
});
