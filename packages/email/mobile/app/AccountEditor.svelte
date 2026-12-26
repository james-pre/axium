<script lang="ts">
	import {
		checkAccount,
		checkText,
		editAccount,
		importYears,
		needsCheck,
		newAccount,
		saveAccount,
		usualPorts,
		withSuggestions,
		type AccountDraft,
	} from '@axium/email/client';
	import type { MailServer, ServerCertificate } from '@axium/email/common';
	import Field from '@axium/mobile/components/Field';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import Select from '@axium/mobile/components/Select';
	import check from '@axium/mobile/icons/check';
	import { confirmAction, errorMessage, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { loadAccounts, store } from './store.svelte';

	const {
		id,
		onclose,
		...rest
	}: {
		/** Not set for a new account */
		id: string | null;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const kinds = ['incoming', 'outgoing'] as const;
	type Kind = (typeof kinds)[number];

	const account = store.user.accounts?.find(account => account.id == id);
	const initial = account ? editAccount(account) : newAccount();

	let draft = $state<AccountDraft>(structuredClone(initial)),
		aliases = $state(initial.aliases.join(', ')),
		untrusted = $state<Partial<Record<Kind, ServerCertificate | null>>>({}),
		saving = $state(false),
		message = $state('');

	let suggestedFor = '';

	async function suggest(): Promise<void> {
		const { address } = draft;
		if (account || !address.includes('@') || address == suggestedFor) return;
		if (draft.incoming.host && !suggestedFor) return;
		suggestedFor = address;
		const suggested = await withSuggestions(store.user.id, $state.snapshot(draft)).catch(() => null);
		if (suggested && draft.address == address) Object.assign(draft, { incoming: suggested.incoming, outgoing: suggested.outgoing });
	}

	function changeEncryption(kind: Kind, encryption: MailServer['encryption']): void {
		const server = draft[kind];
		if (server.port == usualPorts[kind][server.encryption]) server.port = usualPorts[kind][encryption];
		server.encryption = encryption;
	}

	/** Checks the servers, returning whether they can be used. */
	async function isUsable(wanted: AccountDraft): Promise<boolean> {
		if (!needsCheck(wanted, account)) return true;
		const { incoming, outgoing } = await checkAccount(store.user.id, wanted);
		untrusted = { incoming: incoming.certificate, outgoing: outgoing?.certificate };
		const problems = [checkText(incoming, wanted.incoming), outgoing && checkText(outgoing, wanted.outgoing)];
		message = [...new Set(problems.filter(problem => problem))].join('\n');
		return !message;
	}

	async function save(): Promise<void> {
		if (saving) return;
		saving = true;
		message = '';
		try {
			const wanted = { ...$state.snapshot(draft), aliases: aliases.split(/[\s,;]+/).filter(alias => alias) };
			if (!(await isUsable(wanted))) return;
			await saveAccount(store.user.id, wanted, account);
			if (!account) toast(text('email.accounts.connected'));
			onclose();
			await loadAccounts();
		} catch (error) {
			message = errorMessage(error);
		} finally {
			saving = false;
		}
	}

	function trust({ fingerprint, pem }: ServerCertificate): void {
		for (const kind of kinds) {
			if (untrusted[kind]?.fingerprint != fingerprint) continue;
			draft[kind].certificate = pem;
			untrusted[kind] = null;
		}
		message = '';
	}

	async function close(): Promise<void> {
		const isChanged = JSON.stringify(draft) != JSON.stringify(initial) || aliases != initial.aliases.join(', ');
		if (isChanged && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		onclose();
	}
</script>

{#snippet toggle(label: string, checked: boolean, onchange: (checked: boolean) => void)}
	<gridLayout columns="*, auto" class="toggle">
		<label col="0" text={label} textWrap verticalAlignment="middle" />
		<switch col="1" {checked} oncheckedChange={event => event.value != checked && onchange(!!event.value)} />
	</gridLayout>
{/snippet}

{#snippet passwordField(label: string, value: string, onchange: (value: string) => void)}
	<textField
		class="password"
		secure
		hint={label}
		text={value}
		autocapitalizationType="none"
		autocorrect={false}
		ontextChange={event => event.value != value && onchange(event.value)}
	/>
{/snippet}

{#snippet server(kind: Kind)}
	<Field
		label={text('email.accounts.host')}
		bind:value={() => draft[kind].host, host => (draft[kind].host = host ?? '')}
		keyboardType="url"
	/>
	<gridLayout columns="*, *" class="connection">
		<Field
			col="0"
			label={text('email.accounts.port')}
			bind:value={() => draft[kind].port?.toString(), port => (draft[kind].port = Number.parseInt(port ?? '') || null)}
			keyboardType="phone"
			marginRight={8}
		/>
		<Select
			col="1"
			title={text('email.accounts.encryption')}
			options={[
				{ value: 'tls' as const, label: text('email.encryption.tls') },
				{ value: 'starttls' as const, label: text('email.encryption.starttls') },
			]}
			value={draft[kind].encryption}
			onchange={encryption => changeEncryption(kind, encryption)}
			verticalAlignment="top"
		/>
	</gridLayout>
	<Field
		label={text('email.accounts.username')}
		bind:value={() => draft[kind].username, username => (draft[kind].username = username ?? '')}
		keyboardType="email"
	/>
	{const certificate = $derived(untrusted[kind])}
	{#if certificate}
		<stackLayout class="certificate">
			<label text={text('email.accounts.certificate_help', { host: draft[kind].host })} textWrap />
			<label class="subtle detail" text={certificate.subject} textWrap />
			<label
				class="subtle detail"
				text={text('email.accounts.certificate_fingerprint', { fingerprint: certificate.fingerprint })}
				textWrap
			/>
			<label
				class="subtle detail"
				text={text('email.accounts.certificate_expires', { date: certificate.validTo.toLocaleDateString() })}
			/>
			<button
				class="secondary"
				text={text('email.accounts.certificate_accept')}
				horizontalAlignment="left"
				ontap={() => trust(certificate)}
			/>
		</stackLayout>
	{:else if draft[kind].certificate}
		<label class="subtle help" text={text('email.accounts.certificate_saved', { host: draft[kind].host })} textWrap />
	{/if}
{/snippet}

<Overlay title={text(account ? 'email.accounts.edit' : 'email.accounts.add')} onclose={close} {...rest}>
	{#snippet actions()}
		{#if saving}
			<ProgressRing size={20} margin="10 12" verticalAlignment="middle" />
		{:else}
			<IconButton icon={check} class="accent" label={text('email.settings.save')} ontap={save} />
		{/if}
	{/snippet}

	<scrollView>
		<stackLayout class="AccountEditor">
			{#if message}<label class="danger message" text={message} textWrap />{/if}

			{#if account}
				<label class="subtle help" text={draft.address} />
			{:else}
				<Field label={text('email.accounts.address')} bind:value={draft.address} keyboardType="email" onblur={suggest} />
			{/if}
			{@render passwordField(
				text(account ? 'email.accounts.password_kept' : 'email.accounts.password'),
				draft.password ?? '',
				password => (draft.password = password || undefined)
			)}
			<label class="subtle help" text={text('email.accounts.password_help')} textWrap />
			<Field label={text('email.accounts.name')} bind:value={draft.name} autocapitalizationType="words" />
			<label class="subtle help" text={text('email.accounts.name_help')} textWrap />
			<Field label={text('email.accounts.aliases')} bind:value={aliases} keyboardType="email" />
			<label class="subtle help" text={text('email.mobile.aliases_help')} textWrap />

			<label class="section" text={text('email.accounts.incoming')} />
			{@render server('incoming')}

			<label class="section" text={text('email.accounts.outgoing')} />
			{@render toggle(text('email.accounts.can_send'), draft.outgoing.enabled, enabled => (draft.outgoing.enabled = enabled))}
			{#if draft.outgoing.enabled}
				{@render server('outgoing')}
				{@render passwordField(
					text('email.accounts.server_password'),
					draft.outgoing.password ?? '',
					password => (draft.outgoing.password = password || undefined)
				)}
			{/if}

			<label class="section" text={text('email.settings.$title')} />
			<label class="subtle" text={text('email.accounts.since')} marginBottom={4} />
			<Select
				title={text('email.accounts.since')}
				options={importYears.map(years => ({
					value: years as number,
					label: text(`email.accounts.years.${years}`),
				}))}
				value={draft.years}
				onchange={years => (draft.years = years)}
				marginBottom={8}
			/>
			{@render toggle(text('email.accounts.separate'), draft.separate, separate => (draft.separate = separate))}
			{@render toggle(text('email.accounts.keep'), draft.keep, keep => (draft.keep = keep))}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.AccountEditor {
		padding: 0 20 32 20;
	}

	.section {
		margin: 20 0 8 0;
		font-weight: bold;
		color: var(--fg-strong);
	}

	.help {
		margin: 0 0 12 0;
	}

	.password {
		height: 54;
		padding: 0 16;
		margin-bottom: 8;
	}

	.toggle {
		padding: 8 0;
	}

	.message {
		margin-bottom: 12;
		color: var(--fg-error);
	}

	.certificate {
		padding: 12 16;
		margin-bottom: 8;
		border-width: 1;
		border-color: var(--fg-warning);
		border-radius: 8;
	}

	.detail {
		margin-top: 6;
	}
</style>
