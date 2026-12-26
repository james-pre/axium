import { fetchAPI, text } from '@axium/client';
import type { User } from '@axium/core';
import * as locales from '@james-pre/locales';
import * as z from 'zod';
import { EmailAccount, MailServer, MailServerInit } from '../common.js';
import type { Email, EmailAccountInit, ServerCheck, ServerChecks } from '../common.js';

/** A user along with their external accounts */
export type Owner = Pick<User, 'username'> & { accounts?: EmailAccount[] };

/** The addresses of an external account */
export function addressesOf({ address, aliases }: Pick<EmailAccount, 'address' | 'aliases'>): string[] {
	return [address, ...aliases];
}

export function findAccount({ accounts }: Pick<Owner, 'accounts'>, id?: string | null): EmailAccount | undefined {
	return id ? accounts?.find(account => account.id == id) : undefined;
}

/** Accounts that are shown as their own mailbox */
export function separateAccounts({ accounts = [] }: Pick<Owner, 'accounts'>): EmailAccount[] {
	return accounts.filter(({ separate }) => separate);
}

/** The messages of a separate account, or all that aren't in one */
export function inMailbox(emails: Email[], owner: Pick<Owner, 'accounts'>, accountId?: string | null): Email[] {
	if (accountId) return emails.filter(email => email.accountId == accountId);
	const separate = new Set(separateAccounts(owner).map(({ id }) => id));
	return separate.size ? emails.filter(email => !email.accountId || !separate.has(email.accountId)) : emails;
}

/** The separate account that a message is shown in, if it is in one */
export function mailboxOf(owner: Pick<Owner, 'accounts'>, { accountId }: Pick<Email, 'accountId'>): string | undefined {
	const account = findAccount(owner, accountId);
	return account?.separate ? account.id : undefined;
}

/** When messages in a mailbox have to be received to certainly be on devices, or `null` if all of them are */
export function newestOnDevices({ accounts = [] }: Pick<Owner, 'accounts'>, accountId?: string | null): Date | null {
	return accounts
		.filter(({ id, separate }) => (accountId ? id == accountId : !separate))
		.reduce<Date | null>(
			(latest, { devicesSince }) => (devicesSince && (!latest || devicesSince > latest) ? devicesSince : latest),
			null
		);
}

/** Messages on a device along with others that were loaded, which may since have been synced as well */
export function withOlder(kept: Email[], older: Email[]): Email[] {
	if (!older.length) return kept;
	const ids = new Set(kept.map(({ id }) => id));
	return [...kept, ...older.filter(({ id }) => !ids.has(id))];
}

/** The account to show for a message, which is only useful if messages of several are listed together */
export function shownAccount(owner: Pick<Owner, 'accounts'>, email: Pick<Email, 'accountId'>): EmailAccount | undefined {
	const account = findAccount(owner, email.accountId);
	return account?.separate ? undefined : account;
}

export function problemText({ problem }: Pick<EmailAccount, 'problem'>): string | null {
	return problem && text(`email.accounts.problem.${problem}`);
}

/** What an account is doing, or what is wrong with it */
export function statusText(account: EmailAccount): string {
	const { isImported, imported, total, synced } = account;
	const problem = problemText(account);
	if (problem) return problem;
	if (isImported && synced) return text('email.accounts.synced', { date: synced.toLocaleString() });
	return total ? text('email.accounts.importing', { imported, total }) : text('email.accounts.connecting');
}

/** Whether what is shown about an account can change soon */
export function isBusy({ isImported, problem }: EmailAccount): boolean {
	return !isImported && !problem;
}

export type ServerDraft = Omit<MailServerInit, 'port'> & { port: number | null };

/** What the user filled in to connect an account or change it */
export interface AccountDraft {
	id?: string;
	address: string;
	/** Defaults to the address */
	name?: string;
	aliases: string[];
	/** The password for both servers, unless the outgoing server has its own */
	password?: string;
	incoming: ServerDraft;
	/** Messages can only be sent from the account if it is enabled */
	outgoing: ServerDraft & { enabled: boolean };
	separate: boolean;
	keep: boolean;
	/** How many years of messages are imported, or everything if it is 0 */
	years: number;
}

/** Choices for how many years of messages are imported, where 0 is everything */
export const importYears = [0, 1, 2, 5, 10] as const;

/** The ports that are usual for each kind of encryption */
export const usualPorts = { incoming: { tls: 993, starttls: 143 }, outgoing: { tls: 465, starttls: 587 } } as const;

function emptyServer(kind: 'incoming' | 'outgoing'): ServerDraft {
	return { host: '', port: usualPorts[kind].tls, encryption: 'tls', username: '', certificate: null };
}

/** The form for connecting an account or changing it */
export function accountForm(existing?: EmailAccount) {
	const { address, name, aliases, separate, keep } = EmailAccount.shape;
	const password = MailServerInit.shape.password.unwrap();
	const server = MailServer.omit({ certificate: true });

	return z
		.object({
			address: existing ? address.readonly() : address,
			password: (existing ? password.optional() : password.clone()).register(locales.zod, {
				password: true,
				help: 'email.accounts.password_help',
				placeholder: existing && 'email.accounts.password_kept',
			}),
			name: name.optional().register(locales.zod, { help: 'email.accounts.name_help' }),
			aliases: aliases.clone().register(locales.zod, { help: 'email.accounts.aliases_help' }),
			years: z.literal(importYears).register(locales.zod, { key: 'email.accounts.since', prefix: 'email.accounts.years' }),
			separate,
			keep,
			incoming: server.clone().register(locales.zod, { key: 'email.accounts.incoming', prefix: 'email.accounts' }),
			outgoing: server
				.extend({
					enabled: z.boolean(),
					password: password.optional().register(locales.zod, { key: 'email.accounts.server_password', password: true }),
				})
				.register(locales.zod, { key: 'email.accounts.outgoing', prefix: 'email.accounts' }),
		})
		.register(locales.zod, { prefix: 'email.accounts' });
}

export function newAccount(): AccountDraft {
	return {
		address: '',
		aliases: [],
		incoming: emptyServer('incoming'),
		outgoing: { ...emptyServer('outgoing'), enabled: true },
		separate: false,
		keep: false,
		years: 0,
	};
}

export function editAccount(account: EmailAccount): AccountDraft {
	const { since } = account;
	const years = since ? Temporal.Now.instant().since(since.toTemporalInstant()).total('hours') / 24 / 365 : 0;
	return {
		id: account.id,
		address: account.address,
		name: account.name,
		aliases: [...account.aliases],
		incoming: { ...account.incoming },
		outgoing: { ...(account.outgoing ?? emptyServer('outgoing')), enabled: !!account.outgoing },
		separate: account.separate,
		keep: account.keep,
		years: importYears.find(choice => choice >= years - 0.1) ?? 0,
	};
}

/** Fills in servers that an address likely uses. */
export async function withSuggestions(userId: string, draft: AccountDraft): Promise<AccountDraft> {
	const { address } = draft;
	const { incoming, outgoing } = await fetchAPI('GET', 'users/:id/email/accounts/servers', { address }, userId);
	return { ...draft, incoming: { ...draft.incoming, ...incoming }, outgoing: { ...draft.outgoing, ...outgoing } };
}

function toServer({ port, password, ...server }: ServerDraft, sharedPassword?: string): MailServerInit {
	if (!server.host.trim() || !server.username || !port) throw new Error(text('email.accounts.incomplete'));
	return { ...server, port, password: password || sharedPassword || undefined };
}

function serversOf({ incoming, outgoing: { enabled, ...outgoing }, password }: AccountDraft) {
	return { incoming: toServer(incoming, password), outgoing: enabled ? toServer(outgoing) : null };
}

/** Tries to log in to both servers. */
export async function checkAccount(userId: string, draft: AccountDraft): Promise<ServerChecks> {
	if (!draft.id && !draft.password) throw new Error(text('email.accounts.incomplete'));
	return await fetchAPI('POST', 'users/:id/email/accounts/check', { ...serversOf(draft), accountId: draft.id }, userId);
}

/** Why a server can't be used, or `null` if it can */
export function checkText({ problem }: ServerCheck, server: Pick<ServerDraft, 'host' | 'port'>): string | null {
	return problem && text(`email.accounts.check.${problem}`, { host: server.host, port: server.port ?? '' });
}

/** When messages have to be received to be imported */
function sinceOf(years: number): Date | null {
	if (!years) return null;
	return new Date(Temporal.Now.zonedDateTimeISO().subtract({ years }).startOfDay().epochMilliseconds);
}

function isSameServer(first: MailServer | null, second: MailServerInit | null): boolean {
	if (!first || !second) return first === second;
	return (
		!second.password &&
		first.host == second.host &&
		first.port == second.port &&
		first.encryption == second.encryption &&
		first.username == second.username &&
		(first.certificate ?? null) === (second.certificate ?? null)
	);
}

/** Whether the servers have to be checked before saving */
export function needsCheck(draft: AccountDraft, existing?: EmailAccount): boolean {
	if (!existing) return true;
	const { incoming, outgoing } = serversOf(draft);
	return !isSameServer(existing.incoming, incoming) || (!!outgoing && !isSameServer(existing.outgoing, outgoing));
}

/** Connects an account or saves changes to it. */
export async function saveAccount(userId: string, draft: AccountDraft, existing?: EmailAccount): Promise<EmailAccount> {
	const { address, aliases, separate, keep, years } = draft;
	const name = draft.name?.trim() || address;
	const { incoming, outgoing } = serversOf(draft);

	if (!existing) {
		const init: EmailAccountInit = { address, name, aliases, separate, keep, since: sinceOf(years), incoming, outgoing };
		return await fetchAPI('PUT', 'users/:id/email/accounts', init, userId);
	}

	return await fetchAPI(
		'PATCH',
		'email/accounts/:id',
		{
			name,
			aliases,
			separate,
			keep,
			since: years == editAccount(existing).years ? undefined : sinceOf(years),
			incoming: isSameServer(existing.incoming, incoming) ? undefined : incoming,
			outgoing: isSameServer(existing.outgoing, outgoing) ? undefined : outgoing,
		},
		existing.id
	);
}

/** Removes an account along with its messages here, but not the ones on its server. */
export async function removeAccount({ id }: EmailAccount): Promise<void> {
	await fetchAPI('DELETE', 'email/accounts/:id', {}, id);
}

export async function syncAccount({ id }: EmailAccount): Promise<void> {
	await fetchAPI('POST', 'email/accounts/:id/sync', {}, id);
}

export async function loadAccounts(userId: string): Promise<EmailAccount[]> {
	return await fetchAPI('GET', 'users/:id/email/accounts', {}, userId);
}
