import type { UserInternal } from '@axium/core';
import { database, type Schema } from '@axium/server/database';
import { withError } from '@axium/server/requests';
import { text } from '@james-pre/locales';
import * as io from 'ioium/node';
import { sql, type Transaction } from 'kysely';
import { pick } from 'utilium';
import { formatEventSpan, toZonedEvent, type Attendee, type AttendeeStatus, type Event } from '../common.js';
import { recurrenceText } from '../client/recurrence.js';
import type { ForeignEvent } from '../ics/read.js';
import { eventToICS, type Method } from '../ics/write.js';
import { selectEvents, toEvent, touchEvent } from './events.js';
import { eventAnswered, eventCanceled, eventSaved, recipientsFor } from './notifications.js';
import { rescheduleReminders } from './reminders.js';

export interface Message {
	/** The user it is sent for */
	userId: string;
	/** An address from {@link Mailer.addressFor} */
	from: string;
	to: { name?: string | null; address: string }[];
	subject: string;
	text: string;
	method: Method;
	ics: string;
}

/** Sends messages about events to people outside this server */
export interface Mailer {
	/** The address to send a user's messages from, which is `preferred` if they can use it, or `null` if they can't send any */
	addressFor(userId: string, preferred?: string | null): Promise<string | null>;
	send(message: Message): Promise<void>;
	/** Every address a user gets messages at, in lower case */
	addressesOf(userId: string): Promise<string[]>;
}

let mailer: Mailer | undefined;

/** Sets how to email people outside this server, which can't be invited without it. */
export function useMailer(implementation: Mailer): void {
	mailer = implementation;
}

export async function emailAddressFor(userId: string): Promise<string | null> {
	return (await mailer?.addressFor(userId)) ?? null;
}

const isExternal = ({ userId, isOrganizer }: Attendee) => !userId && !isOrganizer;

/** The user on this server that an event is from, or nothing if someone else organizes it */
function organizerOf(event: Event, ownerId: string): string | undefined {
	const organizer = event.attendees.find(attendee => attendee.isOrganizer);
	return organizer ? (organizer.userId ?? undefined) : ownerId;
}

const titleOf = (event: Pick<Event, 'summary'>) => event.summary || text('calendar.mobile.untitled');

const subjects = {
	REQUEST: 'calendar.email.invited',
	CANCEL: 'calendar.email.canceled',
} as const;

/** Sends people outside this server an event, or tells them it won't happen. */
async function sendEvent(
	event: Event,
	userId: string,
	from: string,
	recipients: Attendee[],
	method: 'REQUEST' | 'CANCEL',
	isChange: boolean
): Promise<void> {
	if (!recipients.length) return;
	const [recipient] = await recipientsFor([userId]);
	const zoned = toZonedEvent(event, event.timeZone ?? recipient.timeZone);

	const details = [
		`${formatEventSpan(zoned)} (${zoned.start.timeZoneId})`,
		event.recurrence && recurrenceText(zoned),
		event.location,
		event.description && '\n' + event.description,
	];

	await mailer!.send({
		userId,
		from,
		to: recipients.map(({ name, email }) => ({ name, address: email })),
		subject: text(isChange && method == 'REQUEST' ? 'calendar.email.changed' : subjects[method], { event: titleOf(event) }),
		text: details.filter(Boolean).join('\n'),
		method,
		ics: eventToICS(zoned, { method, organizerAddress: from }),
	});
}

/** The parts of an event that attendees see */
const sharedFields = [
	'summary',
	'description',
	'location',
	'start',
	'end',
	'isAllDay',
	'recurrence',
	'recurrenceExcludes',
	'timeZone',
] as const;

const scheduleFields = ['start', 'end', 'isAllDay', 'recurrence', 'location'] as const;

function differs(event: Event, previous: Event, fields: readonly (keyof Event)[]): boolean {
	const values = ({ ...other }: Event) => JSON.stringify(fields.map(field => other[field] || null));
	return values(event) != values(previous);
}

/** Runs something that sends messages, whose failure doesn't undo the change to the event */
async function attempt(userId: string, run: () => Promise<unknown>): Promise<void> {
	try {
		await run();
	} catch (error) {
		io.warn(`calendar: could not send messages about an event for ${userId}:`, io.errorText(error));
	}
}

/**
 * Invites people outside this server to an event by email, and sends changes to the ones that were invited before.
 * @param previous The event before it was changed
 * @param invite Whether to invite the ones that weren't
 */
export async function sendInvitations(event: Event, previous: Event | undefined, ownerId: string, invite: boolean): Promise<void> {
	const userId = organizerOf(event, ownerId);
	if (!mailer || !userId) return;

	await attempt(userId, async () => {
		const wasInvited = previous?.attendees.filter(attendee => attendee.invitedFrom) ?? [];
		const from = await mailer!.addressFor(
			userId,
			wasInvited[0]?.invitedFrom ?? event.attendees.find(({ isOrganizer }) => isOrganizer)?.email
		);
		if (!from) return;

		const external = event.attendees.filter(isExternal);
		const added = invite ? external.filter(attendee => !attendee.invitedFrom) : [];
		const known = external.filter(attendee => attendee.invitedFrom);
		const removed = wasInvited.filter(({ email }) => !event.attendees.some(attendee => attendee.email == email));
		const isChanged = !!previous && differs(event, previous, sharedFields);
		if (!added.length && !removed.length && !(isChanged && known.length)) return;

		const isMoved = !!previous && differs(event, previous, scheduleFields);

		await database.transaction().execute(async tx => {
			const { sequence } = await tx
				.updateTable('events')
				.set(eb => ({ sequence: eb('sequence', '+', wasInvited.length ? 1 : 0) }))
				.where('id', '=', event.id)
				.returning('sequence')
				.executeTakeFirstOrThrow();
			event.sequence = sequence;

			if (added.length)
				await tx
					.updateTable('attendees')
					.set({ invitedFrom: from })
					.where('eventId', '=', event.id)
					.where(
						'email',
						'in',
						added.map(({ email }) => email)
					)
					.execute();

			if (!isMoved || !known.length) return;
			await tx
				.updateTable('attendees')
				.set({ status: 'needs-action' })
				.where('eventId', '=', event.id)
				.where('invitedFrom', 'is not', null)
				.execute();
		});

		for (const attendee of added) attendee.invitedFrom = from;
		if (isMoved) for (const attendee of known) attendee.status = 'needs-action';

		await sendEvent(event, userId, from, added, 'REQUEST', false);
		if (isChanged) await sendEvent(event, userId, from, known, 'REQUEST', true);
		await sendEvent({ ...event, attendees: [...event.attendees, ...removed] }, userId, from, removed, 'CANCEL', false);
	});
}

/** Tells people who were invited by email that an event won't happen. */
export async function sendCancellation(event: Event, ownerId: string): Promise<void> {
	const userId = organizerOf(event, ownerId);
	const invited = event.attendees.filter(attendee => attendee.invitedFrom);
	if (!mailer || !userId || !invited.length || (!event.recurrence && event.end.getTime() < Date.now())) return;

	await attempt(userId, async () => {
		const from = await mailer!.addressFor(userId, invited[0].invitedFrom);
		if (from) await sendEvent({ ...event, sequence: (event.sequence ?? 0) + 1 }, userId, from, invited, 'CANCEL', false);
	});
}

/** Tells an organizer outside this server whether a user is going. */
export async function sendAnswer(event: Event, user: Pick<UserInternal, 'id' | 'name'>, status: AttendeeStatus): Promise<void> {
	const organizer = event.attendees.find(attendee => attendee.isOrganizer);
	const self = event.attendees.find(attendee => attendee.userId == user.id);
	if (!mailer || !organizer || organizer.userId || !self || status == 'needs-action') return;

	await attempt(user.id, async () => {
		const from = await mailer!.addressFor(user.id, self.email);
		if (!from) return;
		const zoned = toZonedEvent({ ...event, attendees: [organizer, { ...self, status }] }, event.timeZone ?? 'UTC');

		await mailer!.send({
			userId: user.id,
			from,
			to: [{ name: organizer.name, address: organizer.email }],
			subject: text(`calendar.email.${status}`, { event: titleOf(event) }),
			text: `${text(`calendar.notification.${status}`, { name: user.name })}\n${formatEventSpan(zoned)} (${zoned.start.timeZoneId})`,
			method: 'REPLY',
			ics: eventToICS(zoned, { method: 'REPLY' }),
		});
	});
}

interface StoredEvent extends Event {
	/** When this version was written by another calendar service */
	stamp: Date | null;
}

/** The versions of an event from another calendar service that a user has: the event itself and occurrences that were changed */
async function storedVersions(userId: string, uid: string): Promise<StoredEvent[]> {
	return await selectEvents({ id: userId, roles: [], tags: [] })
		.select('events.stamp')
		.innerJoin('calendars', 'calendars.id', 'events.calId')
		.where('calendars.userId', '=', userId)
		.where('events.uid', '=', uid)
		.execute()
		.then(events => events.map(event => toEvent<StoredEvent>(event)));
}

/** The user's own event that a message is an answer to */
async function invitedEvent(userId: string, uid: string): Promise<Event | undefined> {
	const event = await selectEvents({ id: userId, roles: [], tags: [] })
		.innerJoin('calendars', 'calendars.id', 'events.calId')
		.where(eb => eb.or([eb('events.uid', '=', uid), eb(sql<string>`events.id::text`, '=', uid.toLowerCase())]))
		.select('calendars.userId as ownerId')
		.executeTakeFirst();
	if (!event) return;
	const { ownerId, ...found } = event;
	const encoded = toEvent<Event>(found);
	return organizerOf(encoded, ownerId) == userId ? encoded : undefined;
}

function sameAddress(first: string | undefined, second: string | undefined): boolean {
	return !!first && first.toLowerCase() == second?.toLowerCase();
}

function organizerAddress({ attendees }: Pick<ForeignEvent, 'attendees'>): string | undefined {
	return attendees.find(attendee => attendee.isOrganizer)?.email;
}

/** Whether a message about an event is from before what is stored */
function isOutdated(received: ForeignEvent, stored: StoredEvent): boolean {
	const sequence = stored.sequence ?? 0;
	if (received.sequence != sequence) return received.sequence < sequence;
	return !!received.stamp && !!stored.stamp && received.stamp < stored.stamp;
}

/** The most people and skipped occurrences an event can be saved with */
const maxAttendees = 100,
	maxExcludes = 100;

/** Who is invited, with the user recognized by any of their addresses and added when they were only invited indirectly */
async function attendeesFor(
	event: ForeignEvent,
	user: Pick<UserInternal, 'id' | 'name' | 'email'>,
	address: string
): Promise<Omit<Attendee, 'eventId'>[]> {
	const own = new Set([...(await mailer!.addressesOf(user.id)), user.email?.toLowerCase()]);
	const self = event.attendees.find(({ email, isOrganizer }) => !isOrganizer && own.has(email.toLowerCase())) ?? {
		email: address,
		name: user.name,
		status: 'needs-action',
	};
	const others = event.attendees.filter(attendee => attendee.email != self.email);
	const organizer = others.filter(attendee => attendee.isOrganizer);
	const rest = others.filter(attendee => !attendee.isOrganizer);
	return [...organizer, { ...self, userId: user.id }, ...rest].slice(0, maxAttendees);
}

async function calendarFor(tx: Transaction<Schema>, userId: string): Promise<string> {
	const existing = await tx
		.selectFrom('calendars')
		.select('id')
		.where('userId', '=', userId)
		.orderBy('isDefault', 'desc')
		.orderBy('created')
		.limit(1)
		.executeTakeFirst();
	if (existing) return existing.id;

	const { id } = await tx
		.insertInto('calendars')
		.values({ userId, name: text('app_name.calendar'), isDefault: true })
		.returning('id')
		.executeTakeFirstOrThrow();
	return id;
}

const storedFields = [...sharedFields, 'sequence', 'stamp', 'recurrenceKey'] as const;

/**
 * Stores an event from another calendar service in a user's calendar, or updates it.
 * @param status The user's answer, or nothing to keep it
 */
async function storeEvent(
	received: ForeignEvent,
	user: Pick<UserInternal, 'id' | 'name' | 'email'>,
	address: string,
	versions: StoredEvent[],
	status?: AttendeeStatus
): Promise<string> {
	const stored = versions.find(version => (version.recurrenceKey ?? null) == received.recurrenceKey);
	const series = versions.find(version => !version.recurrenceKey);
	const attendees = await attendeesFor(received, user, address);

	return await database
		.transaction()
		.execute(async tx => {
			// Occurrences that were changed are stored on their own
			const replaced = received.recurrenceKey ? [] : versions.flatMap(({ recurrenceKey }) => recurrenceKey ?? []);
			const values = {
				...pick(received, ...storedFields),
				recurrenceExcludes: [...new Set([...(received.recurrenceExcludes ?? []), ...replaced])].slice(-maxExcludes),
			};

			const { id } = stored
				? await tx.updateTable('events').set(values).where('id', '=', stored.id).returning('id').executeTakeFirstOrThrow()
				: await tx
						.insertInto('events')
						.values({
							...values,
							uid: received.uid,
							calId: series?.calId ?? (await calendarFor(tx, user.id)),
							recurrenceId: received.recurrenceKey ? series?.id : null,
						})
						.returning('id')
						.executeTakeFirstOrThrow();

			if (received.recurrenceKey && series && !series.recurrenceExcludes?.includes(received.recurrenceKey))
				await tx
					.updateTable('events')
					.set({ recurrenceExcludes: [...(series.recurrenceExcludes ?? []), received.recurrenceKey] })
					.where('id', '=', series.id)
					.execute();

			const previous = (stored ?? series)?.attendees.find(({ userId }) => userId == user.id);
			await tx.deleteFrom('attendees').where('eventId', '=', id).execute();
			await tx
				.insertInto('attendees')
				.values(
					attendees.map(attendee => ({
						...pick(attendee, 'email', 'name', 'role', 'userId'),
						eventId: id,
						isOrganizer: !!attendee.isOrganizer,
						status: attendee.userId ? (status ?? previous?.status ?? attendee.status) : attendee.status,
					}))
				)
				.execute();
			await touchEvent(tx, id);
			return id;
		})
		.catch(withError('Could not save the event'));
}

async function eventById(id: string, userId: string): Promise<Event> {
	return toEvent<Event>(await selectEvents({ id: userId, roles: [], tags: [] }).where('events.id', '=', id).executeTakeFirstOrThrow());
}

export interface InvitationState {
	/** The user's answer when they have the event */
	status: AttendeeStatus | null;
	/** The user's version of the event */
	eventId: string | null;
	/** Whether the user got a later version or a cancellation */
	isOutdated: boolean;
}

/** What a user did with an event they were sent */
export async function invitationState(received: ForeignEvent, userId: string): Promise<InvitationState> {
	const versions = await storedVersions(userId, received.uid);
	const stored = versions.find(version => (version.recurrenceKey ?? null) == received.recurrenceKey);
	const known = stored ?? versions[0];
	const self = known?.attendees.find(attendee => attendee.userId == userId);
	return { status: self?.status ?? null, eventId: known?.id ?? null, isOutdated: !!stored && isOutdated(received, stored) };
}

/**
 * Answers an invitation a user got by email, which puts the event in their calendar.
 * @param received The event and any changed occurrences
 * @param address Where the user got the invitation
 */
export async function answerInvitation(
	received: ForeignEvent[],
	user: Pick<UserInternal, 'id' | 'name' | 'email'>,
	address: string,
	status: AttendeeStatus
): Promise<Event> {
	let first: string | undefined;

	for (const event of received.toSorted((a, b) => (a.recurrenceKey ? 1 : 0) - (b.recurrenceKey ? 1 : 0))) {
		const versions = await storedVersions(user.id, event.uid);
		const stored = versions.find(version => (version.recurrenceKey ?? null) == event.recurrenceKey);
		if (!stored || !isOutdated(event, stored)) {
			first ??= await storeEvent(event, user, address, versions, status);
			continue;
		}
		first ??= stored.id;
		await database.updateTable('attendees').set({ status }).where('eventId', '=', stored.id).where('userId', '=', user.id).execute();
	}

	const event = await eventById(first!, user.id);
	await rescheduleReminders([user.id]);
	await sendAnswer(event, user, status);
	return event;
}

export interface ReceivedMessage {
	method: string | null;
	events: ForeignEvent[];
	/** The address the message is from */
	from: string;
	/** The address the user got it at */
	address: string;
}

/** Someone's answer to one of the user's events */
async function receiveAnswer({ events: [answer], from }: ReceivedMessage, userId: string): Promise<void> {
	const event = await invitedEvent(userId, answer.uid);
	const answered = answer.attendees.find(attendee => !attendee.isOrganizer) ?? answer.attendees[0];
	const attendee = event?.attendees.find(({ email, invitedFrom }) => invitedFrom && sameAddress(email, answered?.email));
	if (!event || !attendee || answer.recurrenceKey || attendee.status == answered.status) return;
	if (answer.sequence < (event.sequence ?? 0)) return;
	if (from && !sameAddress(from, attendee.email)) io.debug(`calendar: ${from} answered for another address`);

	await database.transaction().execute(async tx => {
		await tx
			.updateTable('attendees')
			.set({ status: answered.status, ...(answered.name && !attendee.name && { name: answered.name }) })
			.where('eventId', '=', event.id)
			.where('email', '=', attendee.email)
			.execute();
		await touchEvent(tx, event.id);
	});
	await eventAnswered(event, userId, answered.status, { id: '', name: attendee.name || attendee.email });
}

/** A change to an event the user has, which only its organizer can make */
async function receiveChange({ events }: ReceivedMessage, user: Pick<UserInternal, 'id' | 'name' | 'email'>): Promise<void> {
	for (const received of events) {
		const versions = await storedVersions(user.id, received.uid);
		if (!versions.length || !sameAddress(organizerAddress(versions[0]), organizerAddress(received))) continue;

		const stored = versions.find(version => (version.recurrenceKey ?? null) == received.recurrenceKey);
		if (stored && isOutdated(received, stored)) continue;

		const previous = stored ?? versions[0];
		const self = previous.attendees.find(attendee => attendee.userId == user.id);
		const isMoved = differs({ ...previous, ...pick(received, ...scheduleFields) }, previous, scheduleFields);
		const status = received.attendees.find(({ email }) => sameAddress(email, self?.email))?.status ?? 'needs-action';
		const id = await storeEvent(received, user, self?.email ?? '', versions, isMoved ? status : undefined);
		const organizer = received.attendees.find(({ isOrganizer }) => isOrganizer);
		await eventSaved(await eventById(id, user.id), previous, { id: '', name: organizer?.name || organizer?.email || '' });
	}
}

/** The organizer won't have the event, or not with the user */
async function receiveCancellation({ events }: ReceivedMessage, userId: string): Promise<void> {
	for (const received of events) {
		const versions = await storedVersions(userId, received.uid);
		if (!versions.length || !sameAddress(organizerAddress(versions[0]), organizerAddress(received))) continue;

		const series = versions.find(version => !version.recurrenceKey);
		const canceled = versions.find(version => (version.recurrenceKey ?? null) == received.recurrenceKey);
		if (canceled && received.sequence < (canceled.sequence ?? 0)) continue;

		if (canceled) await database.deleteFrom('events').where('id', '=', canceled.id).execute();
		if (received.recurrenceKey && series && !series.recurrenceExcludes?.includes(received.recurrenceKey))
			await database
				.updateTable('events')
				.set({ recurrenceExcludes: [...(series.recurrenceExcludes ?? []), received.recurrenceKey] })
				.where('id', '=', series.id)
				.execute();

		const { start, end, recurrence } = received.recurrenceKey ? received : (canceled ?? received);
		await eventCanceled({ ...(canceled ?? series ?? versions[0]), start, end, recurrence }, [userId]);
	}
}

/** Applies a message about an event the user already has. New invitations wait for the user's answer. */
export async function receiveMessage(message: ReceivedMessage, user: Pick<UserInternal, 'id' | 'name' | 'email'>): Promise<void> {
	if (!message.events.length) return;
	if (message.method == 'REPLY') await receiveAnswer(message, user.id);
	else if (message.method == 'REQUEST') await receiveChange(message, user);
	else if (message.method == 'CANCEL') await receiveCancellation(message, user.id);
	else return;
	await rescheduleReminders([user.id]);
}
