import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import { toVCard, type Address, type Contact } from '@axium/contacts';
import { saveToDownloads, shareFile, writeCacheFile } from '@axium/mobile/files';
import { pickPhoto } from '@axium/mobile/photo';
import { confirmAction, openLink, showMenu, toast, type MenuItem } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { dialedNumber } from './phoneNumbers';
import { deleteContact } from '@axium/contacts/client/sync';
import { savePicture } from './store.svelte';

const vCardType = 'text/x-vcard';

export function mapLink(address: Address): string {
	return 'geo:0,0?q=' + encodeURIComponent(format.address(address).replaceAll('\n', ', '));
}

/** Ways to reach a contact, using their default phone number, email and address */
export function reachActions(contact: Contact): (MenuItem & { id: string })[] {
	const byDefault = <T extends { isDefault: boolean }>(items: T[]) => items.find(item => item.isDefault) ?? items[0];
	const number = byDefault(contact.phones);
	const email = byDefault(contact.emails);
	const address = byDefault(contact.addresses);

	const actions: ((MenuItem & { id: string }) | undefined)[] = [
		number && {
			id: 'call',
			icon: 'phone',
			text: text('contacts.mobile.call'),
			action: () => openLink('tel:' + dialedNumber(number)),
		},
		number && {
			id: 'message',
			icon: 'regular/message',
			text: text('contacts.mobile.message'),
			action: () => openLink('smsto:' + dialedNumber(number)),
		},
		email && {
			id: 'email',
			icon: 'regular/envelope',
			text: text('contacts.list.email'),
			action: () => openLink('mailto:' + email.email),
		},
		address && {
			id: 'directions',
			icon: 'regular/location-dot',
			text: text('contacts.mobile.directions'),
			action: () => openLink(mapLink(address)),
		},
	];

	return actions.filter(action => !!action);
}

function vCardFile(contact: Contact): { path: string; name: string } {
	const name = (format.emailDefault(contact) || format.name(contact).replaceAll(' ', '_') || contact.id) + '.vcf';
	return { path: writeCacheFile(name, toVCard(contact)), name };
}

async function exportContact(contact: Contact): Promise<void> {
	const { path, name } = vCardFile(contact);
	await saveToDownloads(path, name, vCardType);
}

export interface ContactMenuOptions {
	sync: SyncStore;
	onedit(): void;
	/** Runs after the contact is deleted */
	ondelete?(): void;
	/** Whether to include ways to reach the contact */
	reach?: boolean;
}

export function contactMenu(contact: Contact, { sync, onedit, ondelete, reach }: ContactMenuOptions): Promise<void> {
	return showMenu(
		{ header: format.name(contact) || text('contacts.mobile.unnamed') },
		...(reach ? reachActions(contact) : []),
		{ icon: 'pencil', text: text('contacts.edit'), action: onedit },
		{ icon: 'share-nodes', text: text('contacts.mobile.share'), action: () => shareFile(vCardFile(contact).path, vCardType) },
		{ icon: 'file-export', text: text('contacts.export'), action: () => exportContact(contact) },
		{
			icon: 'trash',
			text: text('contacts.delete'),
			danger: true,
			async action() {
				const question = `${text('contacts.delete_confirm')}\n${text('generic.action_irreversible')}`;
				if (!(await confirmAction(question, text('generic.delete')))) return;
				await deleteContact(sync, contact.id);
				ondelete?.();
			},
		}
	);
}

/** Lets the user replace or remove a contact's picture. */
export async function changePicture(sync: SyncStore, contact: Contact): Promise<void> {
	async function replace(): Promise<void> {
		const photo = await pickPhoto();
		if (!photo) return;
		await savePicture(sync, contact.id, photo);
		toast(text('contacts.image.toast_updated'));
	}

	if (!contact.hasPicture) return await replace();

	await showMenu(
		{ icon: 'upload', text: text('contacts.image.update'), action: replace },
		{
			icon: 'trash',
			text: text('contacts.image.remove'),
			danger: true,
			async action() {
				await savePicture(sync, contact.id, null);
				toast(text('contacts.image.toast_removed'));
			},
		}
	);
}
