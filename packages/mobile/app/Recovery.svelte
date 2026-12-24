<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import type { AuthInfo, User } from '@axium/core';
	import envelope from '@axium/mobile/icons/envelope';
	import pen from '@axium/mobile/icons/pen';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, promptText, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { withElevation } from './passkey';

	let { user = $bindable(), recovery, readonly }: { user: User; recovery: AuthInfo['recovery']; readonly: boolean } = $props();

	async function setEmail(email: string | null): Promise<void> {
		user = await withElevation(user.id, () => fetchAPI('PATCH', 'users/:id', { email }, user.id));
	}

	async function edit(): Promise<void> {
		const email = await promptText(text('page.account.edit_email'), user.email ?? '', undefined, {
			keyboardType: 'email',
			autocapitalizationType: 'none',
			autocorrect: false,
		});
		if (email && email != user.email) await setEmail(email.trim());
	}

	async function remove(): Promise<void> {
		if (await confirmAction(text('page.account.remove_email_confirm'), text('page.account.remove_email'))) await setEmail(null);
	}

	async function verify(): Promise<void> {
		await fetchAPI('GET', 'users/:id/verify/email', {}, user.id);
		toast(text('page.account.verification_sent'));
	}

	function manage(): Promise<void> {
		return showMenu(
			{ header: text('generic.email') },
			!!user.email && !user.emailVerified && recovery.email && { icon: envelope, text: text('page.account.verify'), action: verify },
			recovery.email && { icon: pen, text: text('page.account.edit_email'), action: edit },
			!!user.email && { icon: trash, text: text('page.account.remove_email'), danger: true, action: remove }
		);
	}
</script>

<stackLayout class="card" ontap={() => !readonly && attempt(manage)}>
	<label class="subtle" text={text('generic.email')} />
	<label text={user.email ?? text('generic.none')} class={user.email ? '' : 'subtle'} />
	{#if user.emailVerified}
		<label class="subtle" text={text('page.account.email_verified_on', { date: user.emailVerified.toLocaleDateString() })} textWrap />
	{/if}
	{#if !recovery.email}
		<label class="subtle" text={text('generic.recovery_method_disabled')} textWrap />
	{/if}
</stackLayout>
