<script lang="ts">
	import { text } from '@axium/client';
	import { FormDialog, ZodForm } from '@axium/client/components';
	import {
		accountForm,
		checkAccount,
		checkText,
		editAccount,
		needsCheck,
		newAccount,
		saveAccount,
		usualPorts,
		withSuggestions,
	} from '@axium/email/client';
	import type { EmailAccount, ServerCertificate } from '@axium/email/common';

	const {
		userId,
		account,
		onsave,
		onclose,
	}: {
		userId: string;
		/** Not set for a new account */
		account?: EmailAccount;
		onsave(account: EmailAccount): unknown;
		onclose(): unknown;
	} = $props();

	const id = $props.id();

	const kinds = ['incoming', 'outgoing'] as const;
	type Kind = (typeof kinds)[number];

	let dialog = $state<HTMLDialogElement>(),
		draft = $state(account ? editAccount(account) : newAccount()),
		untrusted = $state<Partial<Record<Kind, ServerCertificate | null>>>({}),
		checking = $state(false),
		suggestedFor = '';

	/** The encryption that each port was last changed for */
	const encryption = { incoming: draft.incoming.encryption, outgoing: draft.outgoing.encryption };

	$effect(() => dialog?.showModal());

	async function suggest() {
		const { address } = draft;
		if (account || !address || address == suggestedFor) return;
		if (draft.incoming.host && !suggestedFor) return;
		suggestedFor = address;
		const suggested = await withSuggestions(userId, $state.snapshot(draft)).catch(() => null);
		if (!suggested || draft.address != address) return;
		draft = { ...draft, incoming: suggested.incoming, outgoing: suggested.outgoing };
		for (const kind of kinds) encryption[kind] = draft[kind].encryption;
	}

	/** Switches servers with a usual port to the one that is usual for their new encryption. */
	function updatePorts() {
		for (const kind of kinds) {
			const server = draft[kind];
			const previous = encryption[kind];
			if (server.encryption == previous) continue;
			encryption[kind] = server.encryption;
			if (server.port != usualPorts[kind][previous]) continue;
			draft = { ...draft, [kind]: { ...server, port: usualPorts[kind][server.encryption] } };
		}
	}

	async function submit() {
		const wanted = $state.snapshot(draft);
		if (needsCheck(wanted, account)) {
			checking = true;
			try {
				const { incoming, outgoing } = await checkAccount(userId, wanted);
				untrusted = { incoming: incoming.certificate, outgoing: outgoing?.certificate };
				const problems = [checkText(incoming, wanted.incoming), outgoing && checkText(outgoing, wanted.outgoing)];
				const found = problems.filter(problem => problem);
				if (found.length) throw new Error([...new Set(found)].join(' '));
			} finally {
				checking = false;
			}
		}
		onsave(await saveAccount(userId, wanted, account));
	}

	function trust(kind: Kind, certificate: ServerCertificate) {
		for (const other of kinds) {
			if (untrusted[other]?.fingerprint != certificate.fingerprint || draft[other].host != draft[kind].host) continue;
			draft[other].certificate = certificate.pem;
			untrusted[other] = null;
		}
	}
</script>

{#snippet certificate(kind: Kind, { fingerprint, subject, validTo }: ServerCertificate)}
	<div class="certificate" {@attach element => element.scrollIntoView({ block: 'nearest' })}>
		<span>{text('email.accounts.certificate_help', { host: draft[kind].host })}</span>
		<span class="subtle">{subject}</span>
		<span class="subtle fingerprint">{text('email.accounts.certificate_fingerprint', { fingerprint })}</span>
		<span class="subtle">{text('email.accounts.certificate_expires', { date: validTo.toLocaleDateString() })}</span>
		<button type="button" onclick={() => trust(kind, untrusted[kind]!)}>{text('email.accounts.certificate_accept')}</button>
	</div>
{/snippet}

<FormDialog
	bind:dialog
	{submit}
	submitText={checking ? text('email.accounts.checking') : account ? text('email.settings.save') : text('email.accounts.add')}
	cancel={onclose}
	onchange={() => void suggest()}
>
	<ZodForm bind:rootValue={draft} schema={accountForm(account)} idPrefix={id} updateValue={updatePorts} />
	{#each kinds as kind (kind)}
		{#if untrusted[kind]}
			{@render certificate(kind, untrusted[kind])}
		{:else if draft[kind].certificate}
			<span class="subtle">{text('email.accounts.certificate_saved', { host: draft[kind].host })}</span>
		{/if}
	{/each}
</FormDialog>

<style>
	.certificate {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.5em;
		width: 0;
		min-width: 100%;
		padding: 0.75em 1em;
		border: 1px solid var(--fg-warning);
		border-radius: 0.5em;
		overflow-wrap: anywhere;

		span {
			white-space: pre-line;
		}
	}

	.fingerprint {
		font-family: monospace;
	}
</style>
