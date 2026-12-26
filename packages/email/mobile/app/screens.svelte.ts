import { textDocument, parseMailboxes, type Composition, type View } from '@axium/email/client';
import type { Attachment, Mailbox } from '@axium/email/common';
import type { PickedFile } from '@axium/mobile/files';
import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { takeShared } from '@axium/mobile/sharing';

export type Screen =
	| { kind: 'thread'; id: string }
	/** A message being written, with the ID it is saved with */
	| { kind: 'composer'; id: string; composition: Composition; isNew: boolean; files?: PickedFile[] }
	| { kind: 'attachment'; attachment: Attachment }
	| { kind: 'settings' }
	| { kind: 'signature' }
	/** A new account has no ID */
	| { kind: 'account'; id: string | null }
	/** A new filter has no ID */
	| { kind: 'filter'; id: string | null };

/** What another app asked to write */
export interface MessageRequest {
	fields: Partial<Composition>;
	files: PickedFile[];
}

export const navigation = $state<{
	view: View;
	/** The separate external account whose messages are listed */
	account: string | null;
	/** What covers the list, topmost last */
	screens: Screen[];
	requested: MessageRequest | null;
}>({ view: 'inbox', account: null, screens: [], requested: null });

export function openScreen(screen: Screen): void {
	navigation.screens.push(screen);
}

export function closeScreen(): void {
	navigation.screens.pop();
}

function parseAddresses(addresses: string[]): Mailbox[] {
	return addresses.flatMap(address => {
		try {
			return parseMailboxes(address);
		} catch {
			return [];
		}
	});
}

/** What a `mailto:` link asks to write */
function parseLink(link: string): Partial<Composition> {
	const [recipients, search = ''] = link.slice('mailto:'.length).split('?');
	const parameters = new URLSearchParams(search.replaceAll('+', '%2B'));
	const all = (name: string) => [...parameters].filter(([key]) => key.toLowerCase() == name).map(([, value]) => value);
	const body = all('body').join('\n');

	return {
		to: parseAddresses([decodeURIComponent(recipients), ...all('to')]),
		cc: parseAddresses(all('cc')),
		bcc: parseAddresses(all('bcc')),
		subject: all('subject').join(' '),
		...(body && { content: textDocument(body.replaceAll('\r\n', '\n')) }),
	};
}

/** What another app filled in for a message */
function extrasOf(intent: android.content.Intent): Partial<Composition> {
	const { EXTRA_BCC, EXTRA_CC, EXTRA_EMAIL, EXTRA_SUBJECT, EXTRA_TEXT } = android.content.Intent;
	const addresses = (name: string) => parseAddresses(Array.from(intent.getStringArrayExtra(name) ?? []));
	const subject = intent.getStringExtra(EXTRA_SUBJECT);
	const content = intent.getCharSequenceExtra(EXTRA_TEXT)?.toString();
	const to = addresses(EXTRA_EMAIL),
		cc = addresses(EXTRA_CC),
		bcc = addresses(EXTRA_BCC);

	return {
		...(to.length && { to }),
		...(cc.length && { cc }),
		...(bcc.length && { bcc }),
		...(subject && { subject }),
		...(content && { content: textDocument(content) }),
	};
}

onIntent(intent => {
	const data = intent.getData();
	const fields = extrasOf(intent);
	const shared = takeShared(intent);
	const opened = /^\/email\/[^/]+\/([\da-f-]{36})$/.exec(data?.getPath() ?? '')?.[1];

	if (shared) navigation.requested = { fields, files: shared.files };
	else if (intent.getAction() == newAction) navigation.requested = { fields: {}, files: [] };
	else if (opened) navigation.screens.splice(0, navigation.screens.length, { kind: 'thread', id: opened });
	else if (data?.getScheme() == 'mailto') navigation.requested = { fields: { ...parseLink(data.toString()), ...fields }, files: [] };
	else return;

	finishIntent(intent);
});
