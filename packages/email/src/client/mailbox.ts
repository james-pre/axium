import type { IconName } from '@axium/client/icons';
import { emailFolders, parseSearch, type Email, type EmailCounts, type EmailFolder, type EmailListQuery, type Mailbox } from '../common.js';

/** The start of views that list messages with a label */
export const labelPrefix = 'label:';

/** A folder, starred messages, or the messages with a label */
export type View = EmailFolder | 'starred' | `${typeof labelPrefix}${string}`;

export function isView(name: string): name is View {
	return name == 'starred' || name.startsWith(labelPrefix) || emailFolders.includes(name as EmailFolder);
}

/** The icons of the views that aren't for labels, in the order they are shown */
export const viewIcons = {
	inbox: 'inbox',
	starred: 'star',
	sent: 'paper-plane',
	drafts: 'file-lines',
	archive: 'box-archive',
	spam: 'triangle-exclamation',
	trash: 'trash',
} as const satisfies Partial<Record<View, IconName>>;

export type NamedView = keyof typeof viewIcons;

/** How many messages to show next to the name of a view */
export function viewCount(view: View, counts: EmailCounts): number {
	return view == 'inbox' || view == 'spam' || view == 'drafts' ? counts[view] : 0;
}

/**
 * What to list for a view
 * @param account The separate account that is shown
 */
export function viewQuery(view: View, search?: string, account?: string): Partial<EmailListQuery> {
	if (view.startsWith(labelPrefix)) return { account, label: view.slice(labelPrefix.length), search, conversations: true };
	if (view == 'starred') return { account, starred: true, search, conversations: true };

	// Searching covers every folder, except for ones that aren't searched otherwise
	const separate = view == 'trash' || view == 'spam' || view == 'drafts';
	return { account, folder: search && !separate ? undefined : (view as EmailFolder), search, conversations: view != 'drafts' };
}

function matcher(search: string): (email: Email) => boolean {
	const terms = parseSearch(search);
	const includes = (text: string | null | undefined, term: string) => !!text?.toLowerCase().includes(term.toLowerCase());
	const isFor = (mailbox: Mailbox, term: string) => includes(mailbox.name, term) || includes(mailbox.address, term);

	const isRecipient = (email: Email, term: string) =>
		[...email.to, ...email.cc, ...email.bcc].some(mailbox => isFor(mailbox, term)) || includes(email.deliveredTo, term);

	return email =>
		terms.words.every(
			word => includes(email.subject, word) || includes(email.text, word) || isFor(email.from, word) || isRecipient(email, word)
		) &&
		terms.from.every(term => isFor(email.from, term)) &&
		terms.to.every(term => isRecipient(email, term)) &&
		terms.subject.every(term => includes(email.subject, term)) &&
		(!terms.unread || !email.read) &&
		(!terms.starred || email.starred) &&
		(!terms.hasAttachment || email.attachments.some(attachment => !attachment.inline));
}

function newestFirst(first: Email, second: Email): number {
	return +second.received - +first.received || first.id.localeCompare(second.id);
}

/** Lists the messages in a mailbox that match a query, the same way the server does. */
export function listEmails(emails: Email[], query: Partial<EmailListQuery>): Email[] {
	const { starred, label, search } = query;
	const folder = query.folder ?? (starred || label || search ? undefined : 'inbox');
	const matchesSearch = search ? matcher(search) : () => true;

	const matching = emails
		.filter(
			email =>
				(folder ? email.folder == folder : email.folder != 'trash' && email.folder != 'spam') &&
				(!starred || email.starred) &&
				(!label || email.labels.includes(label)) &&
				matchesSearch(email)
		)
		.sort(newestFirst);

	if (!query.conversations) return matching;

	const threads = Map.groupBy(emails, email => email.threadId);
	const listed = new Set<string>();

	return matching.flatMap(email => {
		if (listed.has(email.threadId)) return [];
		listed.add(email.threadId);

		const thread = threads
			.get(email.threadId)!
			.filter(other => other.folder == folder || !['trash', 'spam', 'drafts'].includes(other.folder))
			.sort((first, second) => newestFirst(second, first));

		return {
			...email,
			conversation: {
				ids: thread.filter(other => !folder || other.folder == folder).map(other => other.id),
				count: thread.length,
				unread: thread.filter(other => !other.read).length,
				senders: [...new Set(thread.map(({ from }) => from.name || from.address))],
			},
		};
	});
}

/** The messages in the conversation of a message, oldest first */
export function threadOf(emails: Email[], { threadId, folder }: Pick<Email, 'threadId' | 'folder'>): Email[] {
	return emails
		.filter(email => email.threadId == threadId && (email.folder == folder || !['trash', 'spam'].includes(email.folder)))
		.sort((first, second) => newestFirst(second, first));
}

/** How many messages in each folder are unread, or saved for drafts */
export function countEmails(emails: Email[]): EmailCounts {
	const counts = Object.fromEntries(emailFolders.map(folder => [folder, 0])) as EmailCounts;
	for (const { folder, read } of emails) if (!read || folder == 'drafts') counts[folder]++;
	return counts;
}

/** How many addresses are suggested at once */
const maxSuggestions = 8;

/** Addresses that messages were sent to or received from before, starting with the ones used the most */
export function suggestAddresses(emails: Email[], query: string): Mailbox[] {
	const term = query.toLowerCase();
	const found = new Map<string, Mailbox & { weight: number; last: Date }>();

	function add({ name, address: written }: Mailbox, weight: number, received: Date): void {
		const address = written.toLowerCase();
		if (address.endsWith('@invalid.invalid') || !(address.includes(term) || name?.toLowerCase().includes(term))) return;
		const existing = found.get(address);
		if (!existing) {
			found.set(address, { name, address, weight, last: received });
			return;
		}
		existing.weight += weight;
		if (name && (!existing.name || received > existing.last)) existing.name = name;
		if (received > existing.last) existing.last = received;
	}

	for (const { folder, from, to, cc, bcc, received } of emails) {
		if (folder == 'sent') for (const mailbox of [...to, ...cc, ...bcc]) add(mailbox, 3, received);
		else if (folder == 'inbox' || folder == 'archive') add(from, 1, received);
	}

	return [...found.values()]
		.sort((first, second) => second.weight - first.weight || +second.last - +first.last)
		.slice(0, maxSuggestions)
		.map(({ name, address }) => ({ name, address }));
}
