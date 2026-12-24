import { textDocument, parseMailboxes, type Composition, type View } from '@axium/email/client';
import type { Attachment, Mailbox } from '@axium/email/common';
import { pickedFiles, type PickedFile } from '@axium/mobile/files';
import { onIntent } from '@axium/mobile/intents';

export type Screen =
	| { kind: 'thread'; id: string }
	/** A message being written, with the ID it is saved with */
	| { kind: 'composer'; id: string; composition: Composition; isNew: boolean; files?: PickedFile[] }
	| { kind: 'attachment'; attachment: Attachment }
	| { kind: 'settings' }
	| { kind: 'signature' }
	/** A new filter has no ID */
	| { kind: 'filter'; id: string | null };

/** What another app asked to write */
export interface MessageRequest {
	fields: Partial<Composition>;
	files: PickedFile[];
}

export const navigation = $state<{
	view: View;
	/** What covers the list, topmost last */
	screens: Screen[];
	requested: MessageRequest | null;
}>({ view: 'inbox', screens: [], requested: null });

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
	const { ACTION_MAIN, ACTION_SEND, ACTION_SEND_MULTIPLE } = android.content.Intent;
	const action = intent.getAction() ?? '';
	const data = intent.getData();
	const opened = /^\/email\/[^/]+\/([\da-f-]{36})$/.exec(data?.getPath() ?? '')?.[1];

	if (opened) navigation.screens.splice(0, navigation.screens.length, { kind: 'thread', id: opened });
	else if (data?.getScheme() == 'mailto')
		navigation.requested = { fields: { ...parseLink(data.toString()), ...extrasOf(intent) }, files: [] };
	else if (action == ACTION_SEND || action == ACTION_SEND_MULTIPLE)
		navigation.requested = { fields: extrasOf(intent), files: pickedFiles(intent) };
	else return;

	// The activity keeps its intent, which would run the request again when it is recreated
	intent.setAction(ACTION_MAIN);
	intent.setData(null!);
	intent.setClipData(null!);
});
