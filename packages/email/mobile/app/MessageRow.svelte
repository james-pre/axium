<script lang="ts">
	import { correspondents, isUnread, shortDate, shownAccount } from '@axium/email/client';
	import type { Email } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import check from '@axium/mobile/icons/check';
	import clock from '@axium/mobile/icons/clock';
	import paperclip from '@axium/mobile/icons/paperclip';
	import regularStar from '@axium/mobile/icons/regular/star';
	import star from '@axium/mobile/icons/star';
	import triangleExclamation from '@axium/mobile/icons/triangle-exclamation';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import LabelChips from './LabelChips.svelte';
	import { store } from './store.svelte';

	const {
		email,
		selected,
		selecting,
		unsent,
		onopen,
		onselect,
		onstar,
	}: {
		email: Email;
		selected: boolean;
		/** Whether any row is selected, which replaces the star with a checkbox */
		selecting: boolean;
		/** Whether the message is waiting for a connection to be sent */
		unsent: boolean;
		onopen(): void;
		onselect(): void;
		onstar(): void;
	} = $props();

	const unread = $derived(isUnread(email));
	const weight = $derived(unread ? 'bold' : 'normal');
	const count = $derived(email.conversation?.count ?? 1);
	const account = $derived(shownAccount(store.user, email));
	const hasAttachments = $derived(email.attachments.some(attachment => !attachment.inline));
</script>

<gridLayout columns="auto, *" class={selected ? 'MessageRow selected' : 'MessageRow'}>
	<gridLayout
		col="0"
		class="start"
		verticalAlignment="top"
		accessible
		accessibilityRole={AccessibilityRole.Button}
		accessibilityLabel={text(selecting ? 'email.select' : email.starred ? 'email.unstar' : 'email.star')}
		ontap={selecting ? onselect : onstar}
	>
		{#if selecting}
			<gridLayout class={selected ? 'checkbox checked' : 'checkbox'} verticalAlignment="top">
				{#if selected}<Icon icon={check} size={12} horizontalAlignment="center" verticalAlignment="middle" />{/if}
			</gridLayout>
		{:else}
			<Icon
				icon={email.starred ? star : regularStar}
				size={18}
				class={email.starred ? 'warning' : ''}
				opacity={email.starred ? 1 : 0.5}
				verticalAlignment="top"
			/>
		{/if}
	</gridLayout>

	<gridLayout col="1" rows="auto, auto, auto" columns="*, auto" class="content" ontap={onopen} onlongPress={onselect}>
		<label
			row="0"
			col="0"
			class={unread ? 'names strong' : 'names'}
			text={correspondents(store.user, email) + (count > 1 ? `  ${count}` : '')}
			fontWeight={weight}
			maxLines={1}
		/>
		<stackLayout row="0" col="1" orientation="horizontal" verticalAlignment="middle">
			{#if unsent}<Icon icon={clock} size={13} marginRight={8} verticalAlignment="middle" />{/if}
			{#if email.verification?.result == 'fail'}
				<Icon icon={triangleExclamation} size={13} class="warning" marginRight={8} verticalAlignment="middle" />
			{/if}
			{#if hasAttachments}<Icon icon={paperclip} size={13} marginRight={8} verticalAlignment="middle" />{/if}
			<label class="subtle" text={unsent ? text('email.mobile.unsent') : shortDate(email.received)} />
		</stackLayout>

		<label
			row="1"
			colSpan="2"
			class={unread ? 'subject strong' : 'subject'}
			text={email.subject || text('email.no_subject')}
			fontWeight={weight}
			maxLines={1}
		/>
		<gridLayout row="2" colSpan="2" columns="auto, *, auto">
			<LabelChips col="0" ids={email.labels} />
			<label col="1" class="subtle" text={email.snippet ?? ''} maxLines={1} />
			{#if account}<label col="2" class="subtle account" text={account.name} maxLines={1} />{/if}
		</gridLayout>
	</gridLayout>
</gridLayout>

<style>
	.MessageRow.selected {
		background-color: var(--bg-accent);
	}

	.start {
		padding: 14 12 14 20;
	}

	.content {
		padding: 10 20 10 0;
	}

	.names {
		margin-right: 12;
	}

	.subject {
		font-size: 15;
	}

	.account {
		margin-left: 12;
		font-size: 12;
	}

	.strong {
		color: var(--fg-strong);
	}

	.checkbox {
		width: 18;
		height: 18;
		border-width: 1;
		border-color: var(--fg-disabled);
		border-radius: 5;
	}

	.checkbox.checked {
		background-color: var(--bg-strong);
		border-color: var(--fg-accent);
	}
</style>
