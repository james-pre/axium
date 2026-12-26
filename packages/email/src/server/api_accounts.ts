import type { AsyncResult } from '@axium/core';
import features from '@axium/core/features';
import { getConfig } from '@axium/core/plugins';
import { checkAuthForUser } from '@axium/server/auth';
import { database, type Schema } from '@axium/server/database';
import { error, parseBody, parseSearch, withError } from '@axium/server/requests';
import { addRoute } from '@axium/server/routes';
import * as io from 'ioium/node';
import type { Selectable } from 'kysely';
import * as z from 'zod';
import {
	accountsFeature,
	EmailAccountChanges,
	EmailAccountInit,
	ServerChecksInit,
	type EmailAccount,
	type MailServer,
	type MailServerInit,
} from '../common.js';
import { checkServer, suggestServers } from './accounts/connection.js';
import { decrypt, encrypt, type Credentials } from './accounts/credentials.js';
import { accountJobs, reconnectAccount, syncAccount } from './accounts/session.js';
import { parseLocalAddress } from './mailbox.js';

type StoredAccount = Selectable<Schema['email_external_accounts']>;

function toAccount(account: StoredAccount): EmailAccount {
	const { credentials: _, failures: _failures, problem = null, ...shown } = account;
	return { ...shown, problem };
}

function requireFeature(): void {
	if (!features(accountsFeature)) error(403, 'External accounts are disabled on this server');
}

function toServer({ password: _, ...server }: MailServerInit): string {
	return JSON.stringify(server);
}

function requireExternal(addresses: string[]): void {
	const local = addresses.find(address => parseLocalAddress(address));
	if (local) error(400, `${local} is an address at this server`);
}

function lowerCase(addresses: string[]): string[] {
	return [...new Set(addresses.map(address => address.toLowerCase()))];
}

async function getAccount(id: string): Promise<StoredAccount> {
	return await database
		.selectFrom('email_external_accounts')
		.selectAll()
		.where('id', '=', id)
		.executeTakeFirstOrThrow()
		.catch(withError('Account does not exist', 404));
}

addRoute({
	path: '/api/users/:id/email/accounts',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email/accounts'> {
		await checkAuthForUser(request, userId);
		if (!features(accountsFeature)) return [];

		const accounts = await database
			.selectFrom('email_external_accounts')
			.selectAll()
			.where('userId', '=', userId)
			.orderBy('created')
			.execute()
			.catch(withError('Could not get accounts'));
		return accounts.map(toAccount);
	},
	async PUT(request, { id: userId }): AsyncResult<'PUT', 'users/:id/email/accounts'> {
		const { incoming, outgoing, ...init } = await parseBody(request, EmailAccountInit);
		await checkAuthForUser(request, userId);
		requireFeature();

		if (!incoming.password) error(400, 'The password is missing');
		init.address = init.address.toLowerCase();
		init.aliases = lowerCase(init.aliases);
		requireExternal([init.address, ...init.aliases]);

		const existing = await database.selectFrom('email_external_accounts').select('address').where('userId', '=', userId).execute();
		if (existing.some(({ address }) => address == init.address)) error(409, 'This account is already connected');
		if (existing.length >= getConfig('@axium/email').accounts.user_max) error(403, 'You can not connect more accounts');

		const id = crypto.randomUUID();
		const credentials = encrypt(id, { incoming: incoming.password, outgoing: outgoing?.password });

		const account = await database
			.insertInto('email_external_accounts')
			.values({ ...init, id, userId, credentials, incoming: toServer(incoming), outgoing: outgoing && toServer(outgoing) })
			.returningAll()
			.executeTakeFirstOrThrow()
			.catch(withError('Could not connect account'));

		await syncAccount(account);
		return toAccount(account);
	},
});

/** Users who are having servers checked, which they can only do once at a time */
const checking = new Set<string>();

/** Whether two servers have the same password */
function isSameLogin(first: MailServer | null, second: MailServer | null): boolean {
	return first?.host == second?.host && first?.username == second?.username;
}

/** The saved passwords of an account, as long as they are only sent to the servers they are for */
async function savedPasswords(accountId: string, userId: string, incoming: MailServerInit, outgoing: MailServerInit | null) {
	const account = await getAccount(accountId);
	if (account.userId != userId) error(404, 'Account does not exist');

	const saved = decrypt(accountId, account.credentials);
	return {
		incoming: isSameLogin(incoming, account.incoming) ? saved.incoming : undefined,
		outgoing: isSameLogin(outgoing, account.outgoing) ? (saved.outgoing ?? saved.incoming) : undefined,
	};
}

addRoute({
	path: '/api/users/:id/email/accounts/check',
	params: { id: z.uuid() },
	async POST(request, { id: userId }): AsyncResult<'POST', 'users/:id/email/accounts/check'> {
		const { incoming, outgoing, accountId } = await parseBody(request, ServerChecksInit);
		await checkAuthForUser(request, userId);
		requireFeature();

		if (checking.has(userId)) error(429, 'Wait until the other check is finished');
		checking.add(userId);
		try {
			const saved: Partial<Credentials> = accountId ? await savedPasswords(accountId, userId, incoming, outgoing) : {};
			const password = incoming.password ?? saved.incoming;
			const outgoingPassword = outgoing?.password ?? saved.outgoing ?? incoming.password;
			if (!password || (outgoing && !outgoingPassword)) error(400, 'The password is missing');

			const [incomingCheck, outgoingCheck] = await Promise.all([
				checkServer(incoming, password, 'imap'),
				outgoing && checkServer(outgoing, outgoingPassword!, 'smtp'),
			]);
			return { incoming: incomingCheck, outgoing: outgoingCheck };
		} finally {
			checking.delete(userId);
		}
	},
});

addRoute({
	path: '/api/users/:id/email/accounts/servers',
	params: { id: z.uuid() },
	async GET(request, { id: userId }): AsyncResult<'GET', 'users/:id/email/accounts/servers'> {
		await checkAuthForUser(request, userId);
		requireFeature();
		const { address } = parseSearch(request, z.object({ address: z.email().max(255) }));
		return await suggestServers(address);
	},
});

/** Passwords after a change, which are discarded for a server that is replaced with a different one */
function changedPasswords(account: StoredAccount, { incoming, outgoing }: EmailAccountChanges): Credentials {
	let saved: Partial<Credentials> = {};
	try {
		saved = decrypt(account.id, account.credentials);
	} catch (e) {
		io.warn('email: replacing passwords that can not be read:', io.errorText(e));
	}

	const isKept = !incoming || isSameLogin(incoming, account.incoming);
	const password = incoming?.password ?? (isKept ? saved.incoming : undefined);
	if (!password) error(400, 'The password is missing');

	const isOutgoingKept = outgoing === undefined || isSameLogin(outgoing, account.outgoing);
	return { incoming: password, outgoing: outgoing?.password ?? (isOutgoingKept ? saved.outgoing : undefined) };
}

addRoute({
	path: '/api/email/accounts/:id',
	params: { id: z.uuid() },
	async PATCH(request, { id }): AsyncResult<'PATCH', 'email/accounts/:id'> {
		const changes = await parseBody(request, EmailAccountChanges);
		const account = await getAccount(id);
		await checkAuthForUser(request, account.userId);
		requireFeature();

		const { incoming, outgoing, ...options } = changes;
		if (options.aliases) {
			options.aliases = lowerCase(options.aliases);
			requireExternal(options.aliases);
		}

		const credentials = incoming || outgoing ? encrypt(id, changedPasswords(account, changes)) : undefined;

		const changed = await database
			.transaction()
			.execute(async tx => {
				if (options.since !== undefined)
					await tx.updateTable('email_mailboxes').set({ checked: null }).where('accountId', '=', id).execute();
				return await tx
					.updateTable('email_external_accounts')
					.set({
						id,
						...options,
						credentials,
						incoming: incoming && toServer(incoming),
						outgoing: outgoing && toServer(outgoing),
						...(incoming ? { problem: null, failures: 0 } : {}),
					})
					.where('id', '=', id)
					.returningAll()
					.executeTakeFirstOrThrow();
			})
			.catch(withError('Could not change account'));

		if (incoming || options.since !== undefined || options.aliases) await reconnectAccount(changed);
		return toAccount(changed);
	},
	async DELETE(request, { id }): AsyncResult<'DELETE', 'email/accounts/:id'> {
		const account = await getAccount(id);
		await checkAuthForUser(request, account.userId);

		await accountJobs.cancel(id);
		await database.deleteFrom('email_external_accounts').where('id', '=', id).execute().catch(withError('Could not remove account'));
		return toAccount(account);
	},
});

addRoute({
	path: '/api/email/accounts/:id/sync',
	params: { id: z.uuid() },
	async POST(request, { id }): AsyncResult<'POST', 'email/accounts/:id/sync'> {
		const account = await getAccount(id);
		await checkAuthForUser(request, account.userId);
		requireFeature();
		await syncAccount(account);
		return {};
	},
});
