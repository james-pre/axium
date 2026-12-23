import { database } from '@axium/server/database';
import type { Filter, Mailbox } from '../common.js';
import type { DeliverOptions, MessageData } from './mailbox.js';

function includes(text: string | null | undefined, words: string): boolean {
	return !!text?.toLowerCase().includes(words.toLowerCase());
}

export function matchesFilter(filter: Filter, message: MessageData, hasAttachment: boolean): boolean {
	const conditions: boolean[] = [];

	const inMailbox = (words: string) => (mailbox: Mailbox) => includes(mailbox.address, words) || includes(mailbox.name, words);

	if (filter.from) conditions.push(inMailbox(filter.from)(message.from));
	if (filter.to) conditions.push([...message.to, ...message.cc].some(inMailbox(filter.to)) || includes(message.deliveredTo, filter.to));
	if (filter.subject) conditions.push(includes(message.subject, filter.subject));
	if (filter.words) conditions.push(includes(message.subject, filter.words) || includes(message.text, filter.words));
	if (filter.hasAttachment !== undefined) conditions.push(hasAttachment == filter.hasAttachment);

	return conditions.length > 0 && conditions.every(condition => condition);
}

/** Where and how a received message is stored, using the user's filters */
export async function deliveryOptions(
	userId: string,
	message: MessageData,
	hasAttachment: boolean,
	spam: boolean
): Promise<DeliverOptions> {
	const settings = await database.selectFrom('email_settings').select('filters').where('userId', '=', userId).executeTakeFirst();
	const filters = settings?.filters.filter(filter => matchesFilter(filter, message, hasAttachment)) ?? [];

	if (spam && !filters.some(filter => filter.trusted)) return { folder: 'spam' };

	return {
		folder: filters.find(filter => filter.folder)?.folder ?? 'inbox',
		read: filters.some(filter => filter.read),
		starred: filters.some(filter => filter.starred),
		labels: [...new Set(filters.flatMap(filter => filter.labels))],
	};
}
