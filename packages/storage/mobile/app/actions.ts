import { NetworkError, prefix } from '@axium/client/requests';
import type { AccountInfo } from '@axium/mobile/account';
import { downloadFile, openFile, pickFiles, saveToDownloads, type PickedFile } from '@axium/mobile/files';
import { showForm } from '@axium/mobile/forms';
import { iconForMime } from '@axium/mobile/icons';
import download from '@axium/mobile/icons/download';
import folderArrowUp from '@axium/mobile/icons/folder-arrow-up';
import hashtag from '@axium/mobile/icons/hashtag';
import linkHorizontal from '@axium/mobile/icons/link-horizontal';
import pencil from '@axium/mobile/icons/pencil';
import rotateLeft from '@axium/mobile/icons/rotate-left';
import trash from '@axium/mobile/icons/trash';
import trashCanXmark from '@axium/mobile/icons/trash-can-xmark';
import uploadIcon from '@axium/mobile/icons/upload';
import type { SharedContent } from '@axium/mobile/sharing';
import { confirmAction, copyText, promptText, showMenu, showMessage, toast, type MenuEntry } from '@axium/mobile/ui';
import { createDirectory, createItem } from '@axium/storage/client';
import { contentPath, shortPath, type StorageItemMetadata } from '@axium/storage/common';
import ByteSize from '@james-pre/byte-size';
import { text } from '@james-pre/locales';
import { showModal } from '@nativescript-community/svelte-native';
import type { ComponentProps } from 'svelte';
import { encodeUTF8 } from 'utilium';
import { iteratorToStream } from 'utilium/iterators-streams';
import * as z from 'zod';
import FolderPicker from './FolderPicker.svelte';
import { deleteItemForever, saveItem, store, updateItem, write } from './store.svelte';

const TextFile = z.object({ name: z.string().min(1), content: z.string() });

interface DownloadedItem {
	path: string;
	name: string;
	type: string;
}

/** Downloads an item into the app's cache, as a ZIP for folders. */
export async function fetchItem(item: StorageItemMetadata): Promise<DownloadedItem> {
	if (item.type != 'inode/directory') {
		return { path: await downloadFile(new URL(contentPath(item.id), prefix), item.name), name: item.name, type: item.type };
	}

	const name = item.name + '.zip';
	return { path: await downloadFile(new URL('/raw/storage/directory-zip/' + item.id, prefix), name), name, type: 'application/zip' };
}

export async function openItem(item: StorageItemMetadata): Promise<void> {
	const { path, type } = await fetchItem(item);
	openFile(path, type);
}

async function downloadItem(item: StorageItemMetadata): Promise<void> {
	const { path, name, type } = await fetchItem(item);
	await saveToDownloads(path, name, type);
}

/** Asks whether to replace the items in `parentId` with the uploads' names, resolving with them by name, or `null` if the user declines. */
async function confirmReplacements(names: string[], parentId: string | null): Promise<Map<string, StorageItemMetadata> | null> {
	const conflicts = new Map(
		store.items
			.filter(item => parentId && item.parentId == parentId && !item.trashedAt && names.includes(item.name))
			.map(item => [item.name, item])
	);
	if (!conflicts.size) return conflicts;

	const message =
		conflicts.size == 1
			? text('storage.generic.replace_confirm', { name: conflicts.keys().next().value! })
			: text('storage.generic.replace_confirm_many', { count: conflicts.size });
	return (await confirmAction(message, text('storage.generic.replace'))) ? conflicts : null;
}

type UploadedFile = Omit<PickedFile, 'save'>;

/** Text as a file, for uploading it */
function textFile(name: string, content: string): UploadedFile {
	const data = encodeUTF8(content);
	return { name, size: data.byteLength, type: 'text/plain', stream: () => iteratorToStream([data].values()) };
}

/** Lets the user pick a folder, resolving with its ID, `null` for the root, or nothing if they cancel. */
function pickFolder(props: ComponentProps<typeof FolderPicker>): Promise<string | null | undefined> {
	return showModal<string | null | undefined, object>({ page: FolderPicker, props, fullscreen: false });
}

/** Uploads what another app shared to a folder the user picks. */
export async function uploadShared({ subject, text: content, files }: SharedContent, { userId }: AccountInfo): Promise<void> {
	const uploaded = files.length ? files : [textFile((subject || text('storage.mobile.shared_text')) + '.txt', content)];
	const parentId = await pickFolder({
		title:
			uploaded.length == 1
				? text('storage.mobile.upload_to', { name: uploaded[0].name })
				: text('storage.mobile.upload_many_to', { count: uploaded.length }),
		submitText: text('storage.mobile.upload_here'),
		userId,
	});
	if (parentId === undefined) return;

	try {
		await uploadFiles(uploaded, parentId);
	} catch (error) {
		if (!(error instanceof NetworkError)) throw error;
		await showMessage(text('storage.mobile.upload_offline'));
	}
}

async function uploadFiles(files: UploadedFile[], parentId: string | null): Promise<void> {
	if (!files.length) return;

	const replacements = await confirmReplacements(
		files.map(file => file.name),
		parentId
	);
	if (!replacements) return;

	const total = files.reduce((sum, file) => sum + file.size, 0);
	let uploaded = 0;
	store.upload = {
		label:
			files.length == 1
				? text('storage.generic.uploading_one', { name: files[0].name })
				: text('storage.generic.uploading_many', { count: files.length }),
		uploaded: ByteSize.from(uploaded),
		total: ByteSize.from(total),
	};

	try {
		for (const file of files) {
			const replaced = replacements.get(file.name);
			if (replaced) await deleteItemForever(replaced);

			const item = await write(() =>
				createItem(file.stream(), {
					parentId: parentId ?? undefined,
					name: file.name,
					size: file.size,
					type: file.type,
					onProgress: progress => (store.upload!.uploaded = ByteSize.from(uploaded + progress)),
				})
			);
			saveItem(item);
			uploaded += file.size;
		}
	} finally {
		store.upload = null;
	}

	toast(text('storage.generic.upload_success'));
}

async function newFolder(parentId: string | null): Promise<void> {
	const name = await promptText(text('storage.Add.new_folder'), '', text('storage.Add.create'));
	if (!name) return;
	saveItem(await write(() => createDirectory(name, parentId ?? undefined)));
}

async function newTextFile(parentId: string | null): Promise<void> {
	const init = await showForm({
		title: text('storage.Add.plain_text'),
		schema: TextFile,
		submitText: text('storage.Add.create'),
		localeInfo: { prefix: 'storage.mobile.text_file' },
	});
	if (!init) return;

	const { stream, ...file } = textFile(init.name, init.content);
	saveItem(await write(() => createItem(stream(), { ...file, parentId: parentId ?? undefined })));
}

/** The ways to add items to a folder, or to the root when `parentId` is `null` */
export function addMenu(parentId: string | null): Promise<void> {
	return showMenu(
		{ header: text('storage.Add.text') },
		{ icon: uploadIcon, text: text('storage.Add.upload'), action: async () => uploadFiles(await pickFiles(), parentId) },
		{ icon: iconForMime('inode/directory'), text: text('storage.Add.new_folder'), action: () => newFolder(parentId) },
		{ icon: iconForMime('text/plain'), text: text('storage.Add.plain_text'), action: () => newTextFile(parentId) }
	);
}

async function rename(item: StorageItemMetadata): Promise<void> {
	const name = await promptText(text('storage.generic.rename'), item.name, text('page.files.rename_submit'));
	if (!name || name == item.name) return;
	await updateItem(item, { name });
	toast(text('storage.generic.rename_success'));
}

async function move(item: StorageItemMetadata): Promise<void> {
	const parentId = await pickFolder({
		title: text('storage.generic.move'),
		submitText: text('storage.mobile.move_here'),
		userId: item.userId,
		item,
	});
	if (parentId === undefined || parentId == item.parentId) return;
	await updateItem(item, { parentId });
	toast(text('storage.generic.move_success'));
}

/**
 * The actions the web app offers for an item.
 * @param onremove called once the item is moved to or out of the trash, or deleted
 */
function itemActions(item: StorageItemMetadata, account: AccountInfo, onremove?: () => void): MenuEntry[] {
	if (item.trashedAt)
		return [
			{
				icon: rotateLeft,
				text: text('page.files.trash_page.restore'),
				async action() {
					await updateItem(item, { trash: false });
					onremove?.();
					toast(text('storage.mobile.restored'));
				},
			},
			{
				icon: trashCanXmark,
				text: text('page.files.trash_page.delete'),
				danger: true,
				async action() {
					const message = text('page.files.trash_page.delete_confirm', { name: item.name });
					if (store.preferences.confirm_delete && !(await confirmAction(message, text('page.files.trash_page.delete')))) return;
					await deleteItemForever(item);
					onremove?.();
					toast(text('storage.generic.delete_success'));
				},
			},
		];

	return [
		{ icon: pencil, text: text('storage.generic.rename'), action: () => rename(item) },
		{ icon: folderArrowUp, text: text('storage.generic.move'), action: () => move(item) },
		{ icon: download, text: text('storage.generic.download'), action: () => downloadItem(item) },
		{ icon: linkHorizontal, text: text('storage.List.copy_link'), action: () => copyText(new URL(shortPath(item.id), prefix).href) },
		account.preferences.debug && { icon: hashtag, text: text('storage.generic.copy_id'), action: () => copyText(item.id) },
		{
			icon: trash,
			text: text('storage.generic.trash'),
			danger: true,
			async action() {
				await updateItem(item, { trash: true });
				onremove?.();
				toast(text('storage.generic.trash_success'));
			},
		},
	];
}

export function itemMenu(item: StorageItemMetadata, account: AccountInfo, onremove?: () => void): Promise<void> {
	return showMenu({ header: item.name }, ...itemActions(item, account, onremove));
}
