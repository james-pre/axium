import ByteSize from '@james-pre/byte-size';
import type { AsyncResult } from '@axium/core';
import { recurrenceText } from '@axium/calendar/client/recurrence';
import { toZonedEvent } from '@axium/calendar/common';
import { readICS, type ForeignCalendar, type ForeignEvent } from '@axium/calendar/ics/read';
import {
	answerInvitation,
	invitationState,
	receiveMessage,
	useMailer,
	type InvitationState,
	type Message,
} from '@axium/calendar/server/invitations';
import { checkAuthForUser } from '@axium/server/auth';
import { database } from '@axium/server/database';
import { error, parseBody, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import * as io from 'ioium/node';
import { decodeUTF8, encodeUTF8 } from 'utilium';
import * as z from 'zod';
import { $API } from '@axium/core/api';
import { EmailInit, isCalendarFile, type EmailFolder, type Invitation } from '../common.js';
import { addAttachment, onStored } from '../server/mailbox.js';
import { addressesOf, save, sendingAddress } from '../server/send.js';

async function sendMessage({ userId, from, to, subject, text, method, ics }: Message): Promise<void> {
	const sender = await database
		.selectFrom('users')
		.select(['id', 'name', 'username', 'isAdmin'])
		.where('id', '=', userId)
		.executeTakeFirstOrThrow();

	const init = EmailInit.parse({ from, to, subject, text, isDraft: true });
	const draft = await save(sender, init);
	try {
		await addAttachment(database, draft.id, {
			filename: 'invite.ics',
			contentType: `text/calendar; charset=utf-8; method=${method}`,
			inline: false,
			content: new Uint8Array(encodeUTF8(ics)),
		});
		await save(sender, { ...init, draftId: draft.id, isDraft: false });
	} catch (error) {
		await database.deleteFrom('emails').where('id', '=', draft.id).where('folder', '=', 'drafts').execute();
		throw error;
	}
}

/** The address to send a user's messages from, which has to be one they get the answers at */
async function addressFor(userId: string, preferred?: string | null): Promise<string | null> {
	const isOwn = !!preferred && (await addressesOf(userId)).includes(preferred.toLowerCase());
	return await sendingAddress(userId, isOwn ? preferred : null);
}

useMailer({ addressFor, addressesOf, send: sendMessage });

/** The largest calendar file that is read */
const maxSize = ByteSize.from('1 MB');

interface CalendarMessage extends ForeignCalendar {
	/** The event the message is about, before any of its changed occurrences */
	event: ForeignEvent;
}

/** Reads the event that a message is about. */
async function calendarMessage(emailId: string, timeZone: string): Promise<CalendarMessage | null> {
	const attachments = await database
		.selectFrom('email_attachments')
		.select(['id', 'contentType', 'filename'])
		.where('emailId', '=', emailId)
		.where('size', '<=', maxSize.bytes)
		.execute();

	const files = attachments.filter(isCalendarFile);
	const file = files.find(({ contentType }) => /^text\/calendar/i.test(contentType)) ?? files[0];
	if (!file) return null;

	const { content } = await database
		.selectFrom('email_attachments')
		.select('content')
		.where('id', '=', file.id)
		.executeTakeFirstOrThrow();

	try {
		const { method, events } = readICS(decodeUTF8(content), timeZone);
		const [first] = events;
		if (!first) return null;
		const related = events.filter(({ uid }) => uid == first.uid);
		return { method, events: related, event: related.find(({ recurrenceKey }) => !recurrenceKey) ?? first };
	} catch (error) {
		io.debug('email: could not read an attached calendar file:', io.errorText(error));
		return null;
	}
}

async function recipientOf(emailId: string) {
	return await database
		.selectFrom('emails')
		.innerJoin('users', 'users.id', 'emails.userId')
		.select(['users.id', 'users.name', 'users.email', 'users.username', 'users.preferences'])
		.select(['emails.from', 'emails.deliveredTo', 'emails.verification', 'emails.folder'])
		.where('emails.id', '=', emailId)
		.executeTakeFirstOrThrow()
		.catch(withError('Email does not exist', 404));
}

type Recipient = Awaited<ReturnType<typeof recipientOf>>;

const timeZoneOf = ({ preferences }: Recipient) => preferences?.time_zone ?? 'UTC';

/** Folders with messages that can't change the user's events */
const ignoredFolders: EmailFolder[] = ['sent', 'drafts', 'spam'];

onStored(async (id, { isNew }) => {
	if (!isNew) return;
	const recipient = await recipientOf(id);
	if (recipient.verification?.result == 'fail' || ignoredFolders.includes(recipient.folder)) return;
	const message = await calendarMessage(id, timeZoneOf(recipient));
	if (!message) return;

	const { method, events } = message;
	const address = recipient.deliveredTo ?? '';
	await receiveMessage({ method, events, from: recipient.from.address, address }, recipient);
});

const kinds = { REQUEST: 'request', CANCEL: 'cancel', REPLY: 'reply' } as const;

function toInvitation({ method, event }: CalendarMessage, recipient: Recipient, own: Set<string>, state: InvitationState): Invitation {
	const kind = event.isCanceled ? 'cancel' : (kinds[method as keyof typeof kinds] ?? 'publish');
	const organizer = event.attendees.find(attendee => attendee.isOrganizer);
	const isOwn = !!organizer && own.has(organizer.email.toLowerCase());
	const zoned = toZonedEvent(
		{ ...event, id: '', calId: '', created: new Date(), attendees: [] },
		event.timeZone ?? timeZoneOf(recipient)
	);

	return {
		kind,
		summary: event.summary,
		location: event.location ?? null,
		start: event.start,
		end: event.end,
		isAllDay: event.isAllDay,
		recurrence: recurrenceText(zoned) || null,
		organizer: organizer ? { name: organizer.name, address: organizer.email } : null,
		attendees: event.attendees.map(({ name, email, status }) => ({
			name,
			address: email,
			status: (own.has(email.toLowerCase()) && state.status) || status,
		})),
		...state,
		canAnswer: kind == 'request' && !!organizer && !isOwn && !state.isOutdated,
	};
}

async function invitationIn(emailId: string, recipient: Recipient): Promise<Invitation | null> {
	const message = await calendarMessage(emailId, timeZoneOf(recipient));
	if (!message) return null;
	const own = new Set(await addressesOf(recipient.id));
	return toInvitation(message, recipient, own, await invitationState(message.event, recipient.id));
}

addRoute({
	path: '/api/email/:id/invitation',
	params: { id: z.uuid() },
	async GET(request, { id }): AsyncResult<'GET', 'email/:id/invitation'> {
		const recipient = await recipientOf(id);
		await checkAuthForUser(request, recipient.id);
		return { invitation: await invitationIn(id, recipient) };
	},
	async PUT(request, { id }): AsyncResult<'PUT', 'email/:id/invitation'> {
		const { status } = await parseBody(request, $API['email/:id/invitation'].PUT[0]);
		const recipient = await recipientOf(id);
		await checkAuthForUser(request, recipient.id);

		const message = await calendarMessage(id, timeZoneOf(recipient));
		const invitation = message && (await invitationIn(id, recipient));
		if (!invitation?.canAnswer) error(409, 'This message is not an invitation that can be answered');

		const [address] = recipient.deliveredTo ? [recipient.deliveredTo] : await addressesOf(recipient.id);
		await answerInvitation(message!.events, recipient, address, status);
		return { invitation: await invitationIn(id, recipient) };
	},
});
