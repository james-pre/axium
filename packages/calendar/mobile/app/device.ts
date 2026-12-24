import { toEventInit, type EventInitProp } from '@axium/calendar/client';
import {
	answerEvent,
	deleteEvent,
	excludeOccurrence,
	invitationOf,
	invitationsId,
	replaceOccurrence,
	saveEvent,
	setReminders,
	withInvitations,
	zonedEvents,
} from '@axium/calendar/client/sync';
import {
	CalendarPreferences,
	EventInit,
	totalMinutes,
	type AttendeeStatus,
	type Calendar,
	type Event,
	type ZonedEvent,
} from '@axium/calendar/common';
import { wholeDuration } from '@axium/calendar/reminders';
import type { SyncStore } from '@axium/client/sync';
import { builtinColors } from '@axium/core/color';
import type { DeviceCopy } from '@axium/mobile/deviceSync.svelte';
import { asSyncAdapter, contentValues, query, resolver } from '@axium/mobile/provider';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import {
	calendarColorNumber,
	colorNumber,
	deviceEvent,
	eventColumns,
	initFromDevice,
	mergeEvent,
	originalKey,
	parseDuration,
	parseExcludes,
	type DeviceEvent,
	type DevicePerson,
} from './rows';
import { savedContext } from './reminders.svelte';
import { calendarPermissions } from './store.svelte';
import { savedUser } from './sync';

const { Attendees, Calendars, Colors, Events, Reminders } = android.provider.CalendarContract;
const { ContentProviderOperation } = android.content;

/** Values of columns in Android's calendar tables */
const attendeeStatuses: Record<AttendeeStatus, string> = { 'needs-action': '3', accepted: '1', declined: '2', tentative: '4' };
const relationships = { attendee: '1', organizer: '2' };
const requiredAttendee = '1';
const eventStatuses = { confirmed: '1', cancelled: '2' };
const accessLevels = { read: '200', respond: '300', edit: '600', manage: '700' };
const eventColorType = '1';
const reminderMethods = { default: '0', alert: '1' };
const availableBusy = '0';
const maxReminders = '5';

/** How many events to write at once */
const batchSize = 50;

/** The scheme of the links that open events in this app from other ones */
export const eventScheme = 'axium-event';

/** A calendar of the account in Android's calendars */
interface DeviceCalendar {
	rowId: string;
	/** The ID on the server */
	calendarId: string;
	/** What was written, as JSON */
	written: string | null;
	/** Whether the user wants its events on the device, which they can change in calendar apps */
	isSynced: boolean;
}

/** An event of the account in Android's calendars */
interface DeviceEntry {
	rowId: string;
	/** The ID on the server, unless it was created on the device */
	eventId: string | null;
	calendarRowId: string;
	/** The event as it was written, as JSON */
	written: string | null;
	isChanged: boolean;
	isDeleted: boolean;
	/** The recurring event this replaces an occurrence of */
	original: { rowId: string | null; time: number; isAllDay: boolean } | null;
	isCancelled: boolean;
}

/** Whether the event being pushed can't be saved as it is, rather than the server being unreachable */
class InvalidEventError extends Error {}

/** The column that keeps an event as it was written */
const writtenColumn = 'sync_data1';

/** The column that keeps a calendar as it was written. Android uses the ones before it to ask for syncs. */
const calendarWrittenColumn = 'cal_sync5';

/** Copies calendars and events between a sync store and the account's calendars on the device. */
export class DeviceCalendars implements DeviceCopy {
	private readonly uris: Record<'attendees' | 'calendars' | 'colors' | 'events' | 'reminders', android.net.Uri>;

	private readonly preferences: CalendarPreferences;

	constructor(
		private readonly account: android.accounts.Account,
		private readonly userId: string,
		private readonly sync: SyncStore
	) {
		this.preferences = savedContext(userId)?.preferences ?? CalendarPreferences.parse({});
		this.uris = {
			attendees: asSyncAdapter(Attendees.CONTENT_URI, account),
			calendars: asSyncAdapter(Calendars.CONTENT_URI, account),
			colors: asSyncAdapter(Colors.CONTENT_URI, account),
			events: asSyncAdapter(Events.CONTENT_URI, account),
			reminders: asSyncAdapter(Reminders.CONTENT_URI, account),
		};
	}

	private get timeZone(): string {
		return Temporal.Now.timeZoneId();
	}

	/** Limits a query to the account, which the provider doesn't do by itself */
	private readonly ownRows = 'account_name = ? AND account_type = ?';

	private get owner(): string[] {
		return [this.account.name, this.account.type];
	}

	private calendars(): DeviceCalendar[] {
		return query(this.uris.calendars, ['_id', '_sync_id', calendarWrittenColumn, 'sync_events'], this.ownRows, this.owner, cursor => ({
			rowId: cursor.getString(0),
			calendarId: cursor.getString(1),
			written: cursor.getString(2),
			isSynced: !!cursor.getInt(3),
		}));
	}

	private entries(where: string = '', ...parameters: string[]): DeviceEntry[] {
		return query(
			this.uris.events,
			[
				'_id',
				'_sync_id',
				'calendar_id',
				writtenColumn,
				'dirty',
				'deleted',
				'original_id',
				'originalInstanceTime',
				'originalAllDay',
				'eventStatus',
			],
			this.ownRows + where,
			[...this.owner, ...parameters],
			cursor => ({
				rowId: cursor.getString(0),
				eventId: cursor.getString(1),
				calendarRowId: cursor.getString(2),
				written: cursor.getString(3),
				isChanged: !!cursor.getInt(4),
				isDeleted: !!cursor.getInt(5),
				original: cursor.isNull(7)
					? null
					: { rowId: cursor.getString(6), time: Number(cursor.getString(7)), isAllDay: !!cursor.getInt(8) },
				isCancelled: cursor.getString(9) == eventStatuses.cancelled,
			})
		);
	}

	private updateEntry(rowId: string, columns: Record<string, string | null>): void {
		resolver().update(this.uris.events, contentValues(columns), '_id = ?', [rowId]);
	}

	private removeEntry(rowId: string): void {
		resolver().delete(this.uris.events, '_id = ?', [rowId]);
	}

	private people(rowId: string): Pick<DeviceEvent, 'attendees' | 'organizer' | 'answer'> {
		const people = query(
			Attendees.CONTENT_URI,
			['attendeeEmail', 'attendeeName', 'attendeeStatus', 'attendeeRelationship'],
			'event_id = ?',
			[rowId],
			cursor => ({
				email: cursor.getString(0) ?? '',
				name: cursor.getString(1) || null,
				status:
					(Object.keys(attendeeStatuses) as AttendeeStatus[]).find(key => attendeeStatuses[key] == cursor.getString(2)) ??
					'needs-action',
				isOrganizer: cursor.getString(3) == relationships.organizer,
			})
		);
		const others = people.filter(({ email }) => email && email != this.email);
		const person = ({ email, name, status }: DevicePerson): DevicePerson => ({ email, name, status });
		const organizer = others.find(({ isOrganizer }) => isOrganizer);
		return {
			attendees: others
				.filter(({ isOrganizer }) => !isOrganizer)
				.map(person)
				.sort((first, second) => first.email.localeCompare(second.email)),
			organizer: organizer ? person(organizer) : null,
			answer: people.find(({ email }) => email == this.email)?.status ?? null,
		};
	}

	private reminders(rowId: string): number[] {
		const minutes = query(Reminders.CONTENT_URI, ['minutes'], 'event_id = ?', [rowId], cursor => cursor.getInt(0));
		return [...new Set(minutes.filter(minutes => minutes >= 0))].sort((first, second) => first - second);
	}

	/** Reads an event from the device. */
	private read(entry: DeviceEntry, calendarId: string): DeviceEvent {
		const { timeZone } = this;
		const [event] = query(
			this.uris.events,
			[
				'title',
				'description',
				'eventLocation',
				'dtstart',
				'dtend',
				'duration',
				'allDay',
				'eventTimezone',
				'rrule',
				'exdate',
				'eventColor',
			],
			'_id = ?',
			[entry.rowId],
			(cursor): Omit<DeviceEvent, 'attendees' | 'organizer' | 'answer' | 'reminders'> => {
				const start = Number(cursor.getString(3));
				const isAllDay = !!cursor.getInt(6);
				const eventTimeZone = cursor.getString(7) || timeZone;
				return {
					calendarId,
					summary: cursor.getString(0) ?? '',
					description: cursor.getString(1) || null,
					location: cursor.getString(2) || null,
					start,
					length: cursor.isNull(4) ? parseDuration(cursor.getString(5)) : Number(cursor.getString(4)) - start,
					isAllDay,
					timeZone: eventTimeZone,
					recurrence: cursor.getString(8) || null,
					excludes: parseExcludes(cursor.getString(9), isAllDay, eventTimeZone),
					color: cursor.isNull(10) ? null : cursor.getInt(10),
				};
			}
		);
		return { ...event, ...this.people(entry.rowId), reminders: this.reminders(entry.rowId) };
	}

	/** The user's address, which calendar apps look for among an event's people */
	private get email(): string {
		return savedUser({ userId: this.userId }).email ?? this.account.name;
	}

	/** Lets calendar apps offer the same event colors as Axium. */
	public prepare(): void {
		resolver().delete(this.uris.colors, this.ownRows, this.owner);
		for (const [i, color] of builtinColors.entries()) {
			const values = {
				account_name: this.account.name,
				account_type: this.account.type,
				color_type: eventColorType,
				color_index: String(i + 1),
				color: String(colorNumber('00' + color.slice(1))),
			};
			resolver().insert(this.uris.colors, contentValues(values));
		}
	}

	public removeAll(): void {
		resolver().delete(this.uris.calendars, this.ownRows, this.owner);
		resolver().delete(this.uris.colors, this.ownRows, this.owner);
	}

	public get hasChanges(): boolean {
		return this.entries(' AND (dirty = 1 OR deleted = 1)').length > 0;
	}

	/* From the device to the server */

	/**
	 * Sends changes made in other apps to the server.
	 * @returns why some events couldn't be saved
	 */
	public async push(): Promise<string[]> {
		const issues: string[] = [];
		const changed = this.entries(' AND (dirty = 1 OR deleted = 1)');
		// Occurrences need the recurring event to be on the server first
		changed.sort((first, second) => +!!first.original - +!!second.original);

		for (const entry of changed) {
			try {
				await this.pushEntry(entry);
			} catch (error: any) {
				if (error?.status == 403) {
					// `write` puts the event back as it was
					this.removeEntry(entry.rowId);
					issues.push(text('calendar.mobile.not_allowed', { name: this.nameOf(entry) }));
				} else if (error instanceof InvalidEventError) issues.push(error.message);
				else throw error;
			}
		}

		return issues;
	}

	private nameOf({ eventId, written }: DeviceEntry): string {
		const summary = this.findEvent(eventId)?.summary ?? (written && (JSON.parse(written) as DeviceEvent).summary);
		return summary || text('calendar.mobile.untitled');
	}

	private findEvent(id: string | null): Event | undefined {
		return id ? this.sync.get('events').find(event => event.id == id) : undefined;
	}

	private zoned(event: Event): ZonedEvent {
		const [zoned] = zonedEvents([event], withInvitations(this.sync.get('calendars'), [event]), this.timeZone);
		return zoned;
	}

	private deviceEvent(event: ZonedEvent): DeviceEvent {
		return deviceEvent(event, this.userId, this.preferences);
	}

	private async pushEntry(entry: DeviceEntry): Promise<void> {
		const { rowId, eventId } = entry;
		if (entry.original) {
			await this.pushOccurrence(entry, entry.original);
			return;
		}

		if (entry.isDeleted || entry.isCancelled) {
			if (eventId) await deleteEvent(this.sync, eventId);
			this.removeEntry(rowId);
			return;
		}

		const calendarId = this.calendars().find(calendar => calendar.rowId == entry.calendarRowId)?.calendarId;
		if (!calendarId) return;

		const device = this.read(entry, calendarId);

		if (!eventId) {
			const saved = await saveEvent(this.sync, this.checked(initFromDevice(device, this.timeZone)));
			this.updateEntry(rowId, { _sync_id: saved.id });
		} else {
			const current = this.findEvent(eventId);
			// `write` removes events that were deleted on the server
			if (!current) {
				this.updateEntry(rowId, { dirty: '0' });
				return;
			}
			const before = entry.written ? (JSON.parse(entry.written) as DeviceEvent) : this.deviceEvent(this.zoned(current));
			const init = mergeEvent(this.zoned(current), before, device);
			if (init) await saveEvent(this.sync, this.checked(init), eventId);
			await this.pushOwn(current, before, device);
		}

		const sent = JSON.stringify(device);
		const isUnchanged = JSON.stringify(this.read(entry, calendarId)) == sent;
		this.updateEntry(rowId, { [writtenColumn]: sent, ...(isUnchanged && { dirty: '0' }) });
	}

	/** Sends the user's answer and reminders, which they can change for events they can't edit. */
	private async pushOwn(current: Event, before: DeviceEvent, after: DeviceEvent): Promise<void> {
		if (after.answer && after.answer != before.answer && invitationOf(current, this.userId))
			await answerEvent(this.sync, current.id, this.userId, after.answer);

		if (after.reminders.join() == before.reminders.join()) return;
		const later = current.reminders?.filter(reminder => totalMinutes(reminder) < 0) ?? [];
		await setReminders(this.sync, current.id, [...after.reminders.map(wholeDuration), ...later].slice(0, Number(maxReminders)));
	}

	/** Sends a change to one time a recurring event happens, which Android keeps as another event. */
	private async pushOccurrence(entry: DeviceEntry, { rowId, time, isAllDay }: NonNullable<DeviceEntry['original']>): Promise<void> {
		const [parent] = rowId ? this.entries(' AND _id = ?', rowId) : [];
		const source = this.findEvent(parent?.eventId ?? null);

		if (source && parent) {
			const key = originalKey(time, isAllDay);
			if (entry.isDeleted || entry.isCancelled) await excludeOccurrence(this.sync, this.zoned(source), key);
			else {
				const device = this.read(entry, source.calId);
				const init = initFromDevice(device, this.timeZone);
				const { reminders } = this.deviceEvent(this.zoned(source));
				if (device.reminders.join() == reminders.join()) init.reminders = source.reminders;
				this.checked(init);
				await replaceOccurrence(this.sync, this.zoned(source), key, init);
			}
		} else if (parent && !parent.isDeleted) return;

		// The replacement is written as an event of its own
		this.removeEntry(entry.rowId);
	}

	private checked(init: EventInitProp): EventInit {
		const { data, error } = EventInit.safeParse(toEventInit(init));
		if (!error) return data;
		const name = init.summary || text('calendar.mobile.untitled');
		throw new InvalidEventError(`${name}: ${error.issues.map(issue => issue.message).join(', ')}`);
	}

	/* From the server to the device */

	public async write(): Promise<void> {
		const rows = this.writeCalendars();
		await this.writeEvents(rows);
	}

	/**
	 * Makes the device's calendars the same as the sync store's.
	 * @returns the rows of the calendars whose events are kept on the device, by calendar ID
	 */
	private writeCalendars(): Map<string, string> {
		const user = savedUser({ userId: this.userId });
		const existing = new Map(this.calendars().map(calendar => [calendar.calendarId, calendar]));
		const rows = new Map<string, string>();

		for (const calendar of withInvitations(this.sync.get('calendars'), this.sync.get('events'))) {
			const device = existing.get(calendar.id);
			existing.delete(calendar.id);

			const columns = this.calendarColumns(calendar, calendarPermissions(calendar, user));
			const written = JSON.stringify(columns);

			if (!device) {
				const values = contentValues({
					...columns,
					_sync_id: calendar.id,
					[calendarWrittenColumn]: written,
					visible: '1',
					sync_events: '1',
				});
				rows.set(calendar.id, resolver().insert(this.uris.calendars, values)!.getLastPathSegment()!);
				continue;
			}

			if (device.written != written)
				resolver().update(this.uris.calendars, contentValues({ ...columns, [calendarWrittenColumn]: written }), '_id = ?', [
					device.rowId,
				]);
			if (device.isSynced) rows.set(calendar.id, device.rowId);
		}

		for (const { rowId } of existing.values()) resolver().delete(this.uris.calendars, '_id = ?', [rowId]);
		return rows;
	}

	private calendarColumns(calendar: Calendar, permissions: { edit: boolean; manage: boolean }): Record<string, string | null> {
		const level =
			accessLevels[calendar.id == invitationsId ? 'respond' : permissions.manage ? 'manage' : permissions.edit ? 'edit' : 'read'];

		return {
			account_name: this.account.name,
			account_type: this.account.type,
			name: calendar.name,
			calendar_displayName: calendar.name,
			calendar_color: String(calendarColorNumber(calendar)),
			calendar_access_level: level,
			calendar_timezone: this.timeZone,
			ownerAccount: this.email,
			isPrimary: calendar.isDefault && calendar.userId == this.userId ? '1' : '0',
			canOrganizerRespond: '0',
			maxReminders,
			allowedReminders: Object.values(reminderMethods).join(),
			allowedAvailability: availableBusy,
			allowedAttendeeTypes: requiredAttendee,
		};
	}

	private async writeEvents(calendarRows: Map<string, string>): Promise<void> {
		const entries = new Map<string, DeviceEntry>();
		const stored = this.sync.get('events');
		const zoned = zonedEvents(stored, withInvitations(this.sync.get('calendars'), stored), this.timeZone);
		const events = new Map(zoned.map(event => [event.id, event]));

		for (const entry of this.entries()) {
			if (!entry.eventId) continue;
			const event = events.get(entry.eventId);
			const isWanted = event && calendarRows.get(event.calendar!.id) == entry.calendarRowId;
			if (entry.isChanged || entry.isDeleted || (isWanted && !entries.has(entry.eventId))) {
				entries.set(entry.eventId, entry);
				continue;
			}
			this.removeEntry(entry.rowId);
		}

		let operations = new java.util.ArrayList<android.content.ContentProviderOperation>();
		let count = 0;
		const apply = async () => {
			if (operations.isEmpty()) return;
			resolver().applyBatch('com.android.calendar', operations);
			operations = new java.util.ArrayList();
			count = 0;
			await new Promise<void>(resolve => setTimeout(resolve));
		};

		for (const event of events.values()) {
			const calendarRow = calendarRows.get(event.calendar!.id);
			const entry = entries.get(event.id);
			if (!calendarRow || entry?.isChanged || entry?.isDeleted) continue;

			const device = this.deviceEvent(event);
			const written = JSON.stringify(device);
			if (entry?.written == written) continue;

			this.addOperations(
				operations,
				event.id,
				device,
				{ ...eventColumns(device), calendar_id: calendarRow, [writtenColumn]: written },
				entry?.rowId
			);
			if (++count >= batchSize) await apply();
		}
		await apply();
	}

	private addOperations(
		operations: java.util.ArrayList<android.content.ContentProviderOperation>,
		eventId: string,
		{ attendees, organizer, answer, reminders }: DeviceEvent,
		columns: Record<string, string | null>,
		rowId: string | undefined
	): void {
		const index = operations.size();
		const values = contentValues({
			...columns,
			_sync_id: eventId,
			organizer: organizer?.email ?? this.email,
			hasAttendeeData: '1',
			eventStatus: eventStatuses.confirmed,
			customAppPackage: Utils.android.getApplicationContext().getPackageName(),
			customAppUri: `${eventScheme}:${eventId}`,
		});

		const operation = rowId
			? ContentProviderOperation.newUpdate(this.uris.events).withSelection('_id = ?', [rowId])
			: ContentProviderOperation.newInsert(this.uris.events);
		operations.add(operation.withValues(values).build());

		for (const uri of rowId ? [this.uris.attendees, this.uris.reminders] : [])
			operations.add(ContentProviderOperation.newDelete(uri).withSelection('event_id = ?', [rowId!]).build());

		const addDetail = (uri: android.net.Uri, details: Record<string, string | null>) => {
			const row = ContentProviderOperation.newInsert(uri).withValues(contentValues(details));
			if (rowId) row.withValue('event_id', rowId);
			else row.withValueBackReference('event_id', index);
			operations.add(row.build());
		};

		const addPerson = ({ email, name, status }: DevicePerson, relationship: keyof typeof relationships) =>
			addDetail(this.uris.attendees, {
				attendeeEmail: email,
				attendeeName: name,
				attendeeStatus: attendeeStatuses[status],
				attendeeRelationship: relationships[relationship],
				attendeeType: requiredAttendee,
			});

		if (organizer) addPerson(organizer, 'organizer');
		if (answer) addPerson({ email: this.email, name: null, status: answer }, organizer ? 'attendee' : 'organizer');
		for (const attendee of attendees) addPerson(attendee, 'attendee');

		for (const minutes of reminders) addDetail(this.uris.reminders, { minutes: String(minutes), method: reminderMethods.alert });
	}
}
