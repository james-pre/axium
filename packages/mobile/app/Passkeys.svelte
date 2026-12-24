<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import type { Passkey } from '@axium/core';
	import { attempt, confirmAction, promptText, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import Icon from '@axium/mobile/components/Icon';
	import circleCheck from '@axium/mobile/icons/circle-check';
	import circleXmark from '@axium/mobile/icons/circle-xmark';
	import laptopMobile from '@axium/mobile/icons/laptop-mobile';
	import mobile from '@axium/mobile/icons/mobile';
	import pen from '@axium/mobile/icons/pen';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import { createPasskey } from './passkey';

	const { userId, initial, readonly }: { userId: string; initial: Passkey[]; readonly: boolean } = $props();

	let passkeys = $derived(initial);

	function replace(updated: Passkey): void {
		passkeys = passkeys.map(passkey => (passkey.id == updated.id ? updated : passkey));
	}

	async function rename(passkey: Passkey): Promise<void> {
		const name = await promptText(text('page.account.passkeys.edit_name'), passkey.name ?? '');
		if (name === null) return;
		replace(await fetchAPI('PATCH', 'passkeys/:id', { name }, passkey.id));
	}

	async function remove(passkey: Passkey): Promise<void> {
		const message = `${text('page.account.passkeys.delete_confirm')}\n${text('generic.action_irreversible')}`;
		if (!(await confirmAction(message, text('page.account.passkeys.delete')))) return;
		await fetchAPI('DELETE', 'passkeys/:id', {}, passkey.id);
		passkeys = passkeys.filter(other => other.id != passkey.id);
	}

	function manage(passkey: Passkey): Promise<void> {
		return showMenu(
			{ header: passkey.name || text('generic.unnamed') },
			{ icon: pen, text: text('page.account.passkeys.rename'), action: () => rename(passkey) },
			passkeys.length > 1 && { icon: trash, text: text('page.account.passkeys.delete'), danger: true, action: () => remove(passkey) }
		);
	}

	async function create(): Promise<void> {
		passkeys = [...passkeys, await createPasskey(userId)];
	}
</script>

<stackLayout class="card">
	{#each passkeys as passkey (passkey.id)}
		<stackLayout class="passkey" ontap={() => !readonly && attempt(() => manage(passkey))}>
			<label text={passkey.name || text('generic.unnamed')} class={passkey.name ? '' : 'subtle'} />
			<gridLayout rows="auto" columns="auto, *" class="detail">
				<Icon col="0" icon={passkey.deviceType == 'multiDevice' ? laptopMobile : mobile} size={14} verticalAlignment="middle" />
				<label
					col="1"
					class="subtle"
					text={passkey.deviceType == 'multiDevice'
						? text('page.account.passkeys.multi_device')
						: text('page.account.passkeys.single_device')}
				/>
			</gridLayout>
			<gridLayout rows="auto" columns="auto, *" class="detail">
				<Icon col="0" icon={passkey.backedUp ? circleCheck : circleXmark} size={14} verticalAlignment="middle" />
				<label
					col="1"
					class="subtle"
					text={passkey.backedUp ? text('page.account.passkeys.backed_up') : text('page.account.passkeys.not_backed_up')}
				/>
			</gridLayout>
			<label class="subtle" text={text('page.account.passkeys.created', { date: passkey.createdAt.toLocaleString() })} />
		</stackLayout>
	{/each}
	{#if passkeys.length == 1}
		<label class="subtle" text={text('page.account.passkeys.min_one')} textWrap />
	{/if}
	{#if !readonly}
		<gridLayout rows="auto" columns="auto, auto" class="add" horizontalAlignment="center" ontap={() => attempt(create)}>
			<Icon col="0" icon={plus} size={16} verticalAlignment="middle" />
			<label col="1" text={text('mobile.account.add_passkey')} />
		</gridLayout>
	{/if}
</stackLayout>

<style>
	.passkey {
		padding: 8 0;
	}

	.detail label {
		margin-left: 8;
	}

	.add {
		margin-top: 8;
		padding: 12 16;
	}

	.add label {
		margin-left: 8;
	}
</style>
