import type { Init } from '@axium/contacts/common';
import type { PickedFile } from '@axium/mobile/files';
import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { hasPermissions } from '@axium/mobile/permissions';
import { query } from '@axium/mobile/provider';
import { takeOpenedFile, takeShared } from '@axium/mobile/sharing';
import { parsePhone } from './phoneNumbers';

const { ContactsContract } = android.provider;

export type Screen =
	| { kind: 'contact'; id: string }
	/** A new contact has no ID */
	| { kind: 'editor'; id: string | null; initial?: Partial<Init> }
	| { kind: 'settings' }
	/** Contacts to import, which are the phone's without files */
	| { kind: 'import'; files?: PickedFile[] };

/** What covers the list of contacts, topmost last */
export const screens = $state<Screen[]>([]);

function show(screen: Screen): void {
	screens.splice(0, screens.length, screen);
}

function parsedPhone(written: string): Init['phones'] {
	try {
		return [{ ...parsePhone(written), isDefault: true }];
	} catch {
		return [];
	}
}

function initFrom(intent: android.content.Intent): Partial<Init> {
	const { NAME, PHONE, EMAIL, COMPANY, JOB_TITLE, NOTES } = ContactsContract.Intents.Insert;
	const names = intent.getStringExtra(NAME)?.trim().split(/\s+/) ?? [];
	const phone = intent.getStringExtra(PHONE);
	const email = intent.getStringExtra(EMAIL);

	return {
		givenName: names.slice(0, Math.max(names.length - 1, 1)).join(' ') || null,
		surname: names.length > 1 ? names.at(-1) : null,
		company: intent.getStringExtra(COMPANY),
		jobTitle: intent.getStringExtra(JOB_TITLE),
		notes: intent.getStringExtra(NOTES),
		phones: phone ? parsedPhone(phone) : [],
		emails: email ? [{ email, isDefault: true }] : [],
	};
}

/** The ID of the contact that a detail in the phone's contacts belongs to */
function linkedContact(detail: android.net.Uri): string | null {
	if (!hasPermissions(android.Manifest.permission.READ_CONTACTS)) return null;
	return query(detail, ['data1'], null, [], cursor => cursor.getString(0))[0] ?? null;
}

onIntent(intent => {
	const { ACTION_INSERT, ACTION_VIEW } = android.content.Intent;
	const action = intent.getAction();
	const data = intent.getData();

	const id = action == ACTION_VIEW && data?.getHost() == ContactsContract.AUTHORITY ? linkedContact(data) : null;
	const opened = !id && takeOpenedFile(intent);
	const files = opened ? [opened] : takeShared(intent)?.files;
	if (files) return files.length ? show({ kind: 'import', files }) : undefined;

	if (action == ACTION_INSERT || action == newAction) show({ kind: 'editor', id: null, initial: initFrom(intent) });
	else if (id) show({ kind: 'contact', id });
	else return;

	finishIntent(intent);
});
