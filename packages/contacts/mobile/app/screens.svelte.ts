import type { Contact, Init } from '@axium/contacts/common';
import type { PickedFile } from '@axium/mobile/files';
import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { hasPermissions } from '@axium/mobile/permissions';
import type { Photo } from '@axium/mobile/pictures';
import { query } from '@axium/mobile/provider';
import { takeOpenedFile, takeShared } from '@axium/mobile/sharing';
import { insertedBy, type Inserted } from './inserted';
import { withDetails } from './rows';

const { ContactsContract } = android.provider;

export type Screen =
	| { kind: 'contact'; id: string }
	/** A new contact has no ID */
	| { kind: 'editor'; id: string | null; initial?: Partial<Init>; photo?: Photo | null }
	/** Choosing which contact to add details from another app to */
	| { kind: 'add'; inserted: Inserted }
	| { kind: 'settings' }
	/** Contacts to import, which are the phone's without files */
	| { kind: 'import'; files?: PickedFile[] };

/** What covers the list of contacts, topmost last */
export const screens = $state<Screen[]>([]);

function show(screen: Screen): void {
	screens.splice(0, screens.length, screen);
}

/** Edits a contact, or a new one, starting with what another app wants to add to it. */
export function edit(contact: Contact | null, { details, photo }: Inserted): void {
	show({ kind: 'editor', id: contact?.id ?? null, initial: contact ? withDetails(contact, details) : details, photo });
}

/** The ID of the contact that a detail in the phone's contacts belongs to */
function linkedContact(detail: android.net.Uri): string | null {
	if (!hasPermissions(android.Manifest.permission.READ_CONTACTS)) return null;
	return query(detail, ['data1'], null, [], cursor => cursor.getString(0))[0] ?? null;
}

onIntent(intent => {
	const { ACTION_INSERT, ACTION_INSERT_OR_EDIT, ACTION_VIEW } = android.content.Intent;
	const action = intent.getAction();
	const data = intent.getData();

	const id = action == ACTION_VIEW && data?.getHost() == ContactsContract.AUTHORITY ? linkedContact(data) : null;
	const opened = !id && takeOpenedFile(intent);
	const files = opened ? [opened] : takeShared(intent)?.files;
	if (files) return files.length ? show({ kind: 'import', files }) : undefined;

	if (action == ACTION_INSERT || action == newAction) edit(null, insertedBy(intent));
	else if (action == ACTION_INSERT_OR_EDIT) show({ kind: 'add', inserted: insertedBy(intent) });
	else if (id) show({ kind: 'contact', id });
	else return;

	finishIntent(intent);
});
