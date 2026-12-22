import type { Init } from '@axium/contacts/common';
import { onIntent } from '@axium/mobile/intents';
import { hasPermissions } from '@axium/mobile/permissions';
import { query } from '@axium/mobile/provider';
import { parsePhone } from './phoneNumbers';

const { Intents } = android.provider.ContactsContract;

export type Screen =
	| { kind: 'contact'; id: string }
	/** A new contact has no ID */
	| { kind: 'editor'; id: string | null; initial?: Partial<Init> }
	| { kind: 'settings' }
	| { kind: 'import' };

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
	const { NAME, PHONE, EMAIL, COMPANY, JOB_TITLE, NOTES } = Intents.Insert;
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
	const { ACTION_INSERT, ACTION_MAIN, ACTION_VIEW } = android.content.Intent;
	const action = intent.getAction();
	const data = intent.getData();

	const id = action == ACTION_VIEW && data ? linkedContact(data) : null;

	if (action == ACTION_INSERT) show({ kind: 'editor', id: null, initial: initFrom(intent) });
	else if (id) show({ kind: 'contact', id });
	else return;

	// The activity keeps its intent, which would run the request again when it is recreated
	intent.setAction(ACTION_MAIN);
});
