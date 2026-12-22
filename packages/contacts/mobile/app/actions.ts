import type { SyncStore } from '@axium/client/sync';
import { format } from '@axium/contacts/client';
import { toVCard, type Address, type Contact } from '@axium/contacts';
import { saveToDownloads, shareFile, writeCacheFile } from '@axium/mobile/files';
import fileExport from '@axium/mobile/icons/file-export';
import pencil from '@axium/mobile/icons/pencil';
import phone from '@axium/mobile/icons/phone';
import envelope from '@axium/mobile/icons/regular/envelope';
import locationDot from '@axium/mobile/icons/regular/location-dot';
import message from '@axium/mobile/icons/regular/message';
import shareNodes from '@axium/mobile/icons/share-nodes';
import trash from '@axium/mobile/icons/trash';
import upload from '@axium/mobile/icons/upload';
import { pickPhoto } from '@axium/mobile/photo';
import { confirmAction, showMenu, toast, type MenuItem } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { dialedNumber } from './phoneNumbers';
import { deleteContact, savePicture } from './store.svelte';

const vCardType = 'text/x-vcard';

/** Opens a link such as `tel:` in the app the user has for it. */
export function openLink(link: string): void {
	if (!Utils.openUrl(link)) throw new Error(text('contacts.mobile.no_app'));
}

export function mapLink(address: Address): string {
	return 'geo:0,0?q=' + encodeURIComponent(format.address(address).replaceAll('\n', ', '));
}

/** Ways to reach a contact, using their default phone number, email and address */
export function reachActions(contact: Contact): (MenuItem & { id: string })[] {
	const byDefault = <T extends { isDefault: boolean }>(items: T[]) => items.find(item => item.isDefault) ?? items[0];
	const number = byDefault(contact.phones);
	const email = byDefault(contact.emails);
	const address = byDefault(contact.addresses);

	return [
		number && {
			id: 'call',
			icon: phone,
			text: text('contacts.mobile.call'),
			action: () => openLink('tel:' + dialedNumber(number)),
		},
		number && {
			id: 'message',
			icon: message,
			text: text('contacts.mobile.message'),
			action: () => openLink('smsto:' + dialedNumber(number)),
		},
		email && { id: 'email', icon: envelope, text: text('contacts.list.email'), action: () => openLink('mailto:' + email.email) },
		address && {
			id: 'directions',
			icon: locationDot,
			text: text('contacts.mobile.directions'),
			action: () => openLink(mapLink(address)),
		},
	].filter(action => !!action);
}

function vCardFile(contact: Contact): { path: string; name: string } {
	const name = (format.emailDefault(contact) || format.name(contact).replaceAll(' ', '_') || contact.id) + '.vcf';
	return { path: writeCacheFile(name, toVCard(contact)), name };
}

async function exportContact(contact: Contact): Promise<void> {
	const { path, name } = vCardFile(contact);
	if (await saveToDownloads(path, name, vCardType)) toast(text('mobile.files.saved'));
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
		{ icon: pencil, text: text('contacts.edit'), action: onedit },
		{ icon: shareNodes, text: text('contacts.mobile.share'), action: () => shareFile(vCardFile(contact).path, vCardType) },
		{ icon: fileExport, text: text('contacts.export'), action: () => exportContact(contact) },
		{
			icon: trash,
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
		{ icon: upload, text: text('contacts.image.update'), action: replace },
		{
			icon: trash,
			text: text('contacts.image.remove'),
			danger: true,
			async action() {
				await savePicture(sync, contact.id, null);
				toast(text('contacts.image.toast_removed'));
			},
		}
	);
}
