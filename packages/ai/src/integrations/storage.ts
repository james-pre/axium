import type { StorageItemMetadata } from '@axium/storage/common';
import ByteSize from '@james-pre/byte-size';
import mime from 'mime';
import { encodeUTF8 } from 'utilium';
import * as z from 'zod';
import * as tools from '../tools.js';

/** Characters of a file given to the model at once */
const partSize = 20_000;

/** The largest file that is read as text */
const maxTextSize = ByteSize.from('10 MiB');

const maxListed = 50;

const folderType = 'inode/directory';

const Id = z.uuid().describe("The file's ID, from list_files");
const Folder = z.string().min(1).max(1000).describe('The ID of a folder, or its path, e.g. School/Notes');
const Name = z.string().min(1).max(255);

function requireSandbox({ sandbox }: tools.Context): tools.Sandbox {
	if (!sandbox) throw new Error('The sandbox is not available');
	return sandbox;
}

function describe(item: StorageItemMetadata, timeZone: string) {
	const isFolder = item.type == folderType;
	return {
		id: item.id,
		name: item.name,
		type: isFolder ? 'folder' : item.type,
		size: isFolder ? undefined : item.size,
		modified: tools.localTime(item.modifiedAt, timeZone),
	};
}

async function ownItems({ api, userId }: tools.Context): Promise<StorageItemMetadata[]> {
	return (await api('GET', 'users/:id/storage', {}, userId)).items;
}

/** The names of the folders an item is in, or `undefined` if one of them is in trash */
function parentPath(item: StorageItemMetadata, items: Map<string, StorageItemMetadata>): string[] | undefined {
	const names: string[] = [];
	for (let { parentId } = item; parentId;) {
		const parent = items.get(parentId);
		if (!parent) return;
		names.unshift(parent.name);
		({ parentId } = parent);
	}
	return names;
}

/** Finds a folder by its ID, or by a path that ignores case */
async function findFolder(context: tools.Context, idOrPath: string): Promise<string> {
	if (z.uuid().safeParse(idOrPath).success) return idOrPath;

	const items = await ownItems(context);
	let found: StorageItemMetadata | undefined;
	for (const name of idOrPath.split('/').filter(Boolean)) {
		const folders = items.filter(item => item.type == folderType && item.parentId == (found?.id ?? null));
		const next = folders.find(folder => folder.name.toLowerCase() == name.toLowerCase());
		if (!next) {
			const available = folders.map(folder => `"${folder.name}"`).join(', ') || 'none';
			throw new Error(`There is no folder "${name}" in ${found ? `"${found.name}"` : 'the top level'}. Folders there: ${available}`);
		}
		found = next;
	}
	if (!found) throw new Error('Leave `folder` out for the top level');
	return found.id;
}

async function itemsIn({ api, userId }: tools.Context, folderId?: string): Promise<StorageItemMetadata[]> {
	return folderId ? await api('GET', 'storage/directory/:id', {}, folderId) : await api('GET', 'users/:id/storage/root', {}, userId);
}

interface SaveInit {
	name: string;
	folder?: string;
	/** Whether a file with the same name may be replaced */
	replace?: boolean;
}

async function save(context: tools.Context, { name, folder, replace }: SaveInit, content: Uint8Array<ArrayBuffer>) {
	const { api, request, timeZone } = context;
	if (name.includes('/')) throw new Error('`name` can not have slashes; use `folder` to say where the file goes');

	const parentId = folder && (await findFolder(context, folder));
	const existing = (await itemsIn(context, parentId)).filter(item => item.name == name);
	if (existing.length && !replace)
		throw new Error(`There already is a file named "${name}" there. Set \`replace\` to replace its content, or use another name.`);
	if (existing.length > 1)
		throw new Error(`There are ${existing.length} files named "${name}" there, so it is unclear which one to replace`);

	if (existing.length) {
		const [{ id, type }] = existing;
		const headers = { 'Content-Type': type, 'Content-Length': String(content.byteLength) };
		await request('/raw/storage/' + id, { method: 'POST', headers, body: content });
		return describe(await api('GET', 'storage/item/:id', {}, id), timeZone);
	}

	/** Whether the name can be sent in a header */
	const isPlain = /^[\x20-\x7e]*$/.test(name);
	const headers = {
		'Content-Type': mime.getType(name) ?? 'application/octet-stream',
		'X-Name': isPlain ? name : crypto.randomUUID(),
		'X-Size': String(content.byteLength),
		...(parentId && { 'X-Parent': parentId }),
	};
	const response = await request('/raw/storage', { method: 'PUT', headers, body: content });
	const { id }: { id: string } = await response.json();
	const item = isPlain ? await api('GET', 'storage/item/:id', {}, id) : await api('PATCH', 'storage/item/:id', { name }, id);
	return describe(item, timeZone);
}

tools.add({
	name: 'list_files',
	description:
		"Lists a folder in the user's Files, their cloud storage, or finds files and folders by name anywhere in it. " +
		'These are not the files in the sandbox.',
	environment: 'account',
	access: 'read',
	input: z.object({
		folder: Folder.optional().describe('The ID of a folder, or its path, e.g. School/Notes. Leave out for the top level.'),
		search: z.string().max(200).optional().describe('Words in the names of files to find, instead of listing a folder'),
	}),
	async run({ folder, search }, context) {
		const { api, userId, timeZone } = context;

		if (search) {
			const words = search.toLowerCase().split(/\s+/).filter(Boolean);
			const items = new Map((await ownItems(context)).map(item => [item.id, item]));
			const shared = await api('GET', 'users/:id/storage/shared', {}, userId);

			const found = [
				...items.values().map(item => ({ item, path: parentPath(item, items) })),
				...shared.map(item => ({ item, path: [] })),
			]
				.filter(({ item, path }) => path && words.every(word => item.name.toLowerCase().includes(word)))
				.sort((first, second) => +second.item.modifiedAt - +first.item.modifiedAt);

			return {
				files: found
					.slice(0, maxListed)
					.map(({ item, path }) => ({ ...describe(item, timeZone), folder: path?.join('/') || undefined })),
				...(found.length > maxListed && { more: `${found.length - maxListed} older matches are not shown` }),
			};
		}

		const items = await itemsIn(context, folder && (await findFolder(context, folder)));
		const shared = folder ? [] : await api('GET', 'users/:id/storage/shared', {}, userId);
		const sorted = items.sort(
			(first, second) => +(second.type == folderType) - +(first.type == folderType) || first.name.localeCompare(second.name)
		);
		return {
			files: sorted.slice(0, maxListed * 2).map(item => describe(item, timeZone)),
			...(shared.length && { sharedWithUser: shared.slice(0, maxListed).map(item => describe(item, timeZone)) }),
			...(sorted.length > maxListed * 2 && { more: `${sorted.length - maxListed * 2} more are not shown; use search` }),
		};
	},
});

tools.add({
	name: 'read_stored_file',
	description:
		"Reads a text file from the user's Files. Long files are returned in parts: when a result has `next`, call again with it as `offset`.",
	environment: 'account',
	access: 'read',
	untrusted: true,
	input: z.object({
		id: Id,
		offset: z.int().nonnegative().optional().describe('Where to continue reading, from `next` in an earlier result'),
	}),
	async run({ id, offset = 0 }, { api, request, sandbox }) {
		const item = await api('GET', 'storage/item/:id', {}, id);
		if (item.type == folderType) throw new Error(`"${item.name}" is a folder; use list_files with its ID`);

		const advice = sandbox ? 'use copy_to_sandbox to work with it there' : 'it can not be read here';
		if (item.size > maxTextSize) throw new Error(`"${item.name}" is too large to read as text; ${advice}`);

		let text: string;
		try {
			text = new TextDecoder('utf-8', { fatal: true }).decode(await (await request('/raw/storage/' + id)).arrayBuffer());
		} catch (error) {
			if (!(error instanceof TypeError)) throw error;
			throw new Error(`"${item.name}" is not a text file (${item.type}); ${advice}`, { cause: error });
		}

		const end = offset + partSize;
		return { name: item.name, text: text.slice(offset, end), ...(end < text.length && { next: end, length: text.length }) };
	},
});

tools.add({
	name: 'write_stored_file',
	description: "Saves a text file in the user's Files, or replaces the whole content of one there.",
	environment: 'account',
	access: 'write',
	input: z.object({
		name: Name.describe('With an extension, e.g. notes.md'),
		folder: Folder.optional(),
		content: z.string().max(1_000_000),
		replace: z.boolean().optional().describe('Replace the file if there already is one with this name'),
	}),
	async run({ content, ...init }, context) {
		return await save(context, init, encodeUTF8(content));
	},
});

tools.add({
	name: 'update_stored_file',
	description: "Renames a file or folder in the user's Files, moves it to another folder, or puts it in trash.",
	environment: 'account',
	access: 'write',
	input: z.object({
		id: Id.describe('The ID of the file or folder, from list_files'),
		name: Name.optional().describe('The new name, with the extension'),
		folder: Folder.nullable().optional().describe('The ID or path of the folder to move it to, or null for the top level'),
		trash: z.boolean().optional().describe('true to put it in trash, false to take it out'),
	}),
	async run({ id, name, folder, trash }, context) {
		const { api, timeZone } = context;
		const changes = {
			...(name !== undefined && { name }),
			...(folder !== undefined && { parentId: folder && (await findFolder(context, folder)) }),
			...(trash !== undefined && { trash }),
		};
		const item = await api('PATCH', 'storage/item/:id', changes, id);
		return { ...describe(item, timeZone), ...(item.trashedAt && { inTrash: true }) };
	},
});

tools.add({
	name: 'copy_to_sandbox',
	description: "Copies a file from the user's Files to the sandbox, where commands can work with it. Works with any kind of file.",
	environment: 'account',
	access: 'read',
	untrusted: true,
	usesSandbox: true,
	input: z.object({
		id: Id,
		path: z.string().min(1).max(1024).optional().describe("Relative to /work. Defaults to the file's name."),
	}),
	async run({ id, path }, context) {
		const { api, request, signal } = context;
		const sandbox = requireSandbox(context);
		const item = await api('GET', 'storage/item/:id', {}, id);
		if (item.type == folderType) throw new Error(`"${item.name}" is a folder; copy its files one at a time`);

		const { body } = await request('/raw/storage/' + id);
		const target = path ?? item.name;
		await sandbox.write(target, body ?? new Uint8Array(), signal);
		return { path: target, size: item.size };
	},
});

tools.add({
	name: 'copy_from_sandbox',
	description: "Saves a file from the sandbox in the user's Files.",
	environment: 'account',
	access: 'write',
	usesSandbox: true,
	input: z.object({
		path: z.string().min(1).max(1024).describe('Relative to /work, or absolute'),
		name: Name.optional().describe('Defaults to the name it has in the sandbox'),
		folder: Folder.optional(),
		replace: z.boolean().optional().describe('Replace the file if there already is one with this name'),
	}),
	async run({ path, name = path.split('/').at(-1)!, ...init }, context) {
		const content = await requireSandbox(context).read(path, context.signal);
		return await save(context, { name, ...init }, new Uint8Array(content));
	},
});
