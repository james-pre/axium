<script lang="ts">
	import type { IconName } from '@axium/client/icons';
	import { mailboxText, verificationSummary } from '@axium/email/client';
	import { hasInvitation, type Email } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { showModal } from '@nativescript-community/svelte-native';
	import { AccessibilityRole } from '@nativescript/core';
	import AttachmentList from './AttachmentList.svelte';
	import Invitation from './Invitation.svelte';
	import LabelChips from './LabelChips.svelte';
	import MessageBody from './MessageBody.svelte';
	import MessageDetails from './MessageDetails.svelte';
	import { changeMessages, store } from './store.svelte';

	const {
		email,
		expanded,
		ontoggle,
		onreply,
		onforward,
	}: {
		email: Email;
		expanded: boolean;
		ontoggle(): void;
		onreply(all: boolean): void;
		onforward(): void;
	} = $props();

	const verification = $derived(verificationSummary(email));
	const listed = $derived(email.attachments.filter(attachment => !attachment.inline));
	const recipients = $derived([...email.to, ...email.cc]);
	const hasOthers = $derived(recipients.length > 1 || email.replyTo.length > 1);
	const unsent = $derived(store.mailbox.unsent.has(email.id));
	const recipientNames = $derived(recipients.map(mailbox => mailbox.name || mailbox.address).join(', '));

	async function showDetails(): Promise<void> {
		await showModal({ page: MessageDetails, props: { email }, fullscreen: false, animated: false });
	}
</script>

{#snippet button(icon: IconName, label: string, action: () => void)}
	<gridLayout
		columns="auto, auto"
		class="action"
		accessible
		accessibilityRole={AccessibilityRole.Button}
		accessibilityLabel={label}
		ontap={action}
	>
		<Icon col="0" i={icon} size={15} verticalAlignment="middle" />
		<label col="1" class="action-label" text={label} />
	</gridLayout>
{/snippet}

<stackLayout class="ThreadMessage">
	<gridLayout columns="*, auto">
		<gridLayout col="0" rows="auto, auto" columns="auto, *" class="names" ontap={ontoggle}>
			<label row="0" col="0" class="from" text={email.from.name || email.from.address || text('email.from_you')} maxLines={1} />
			{#if expanded && verification?.level == 'verified'}
				<Icon
					row="0"
					col="1"
					i="shield-check"
					size={14}
					class="accent"
					horizontalAlignment="left"
					verticalAlignment="middle"
					marginLeft={8}
				/>
			{/if}
			<label
				row="1"
				colSpan="2"
				class="subtle"
				text={expanded ? mailboxText({ address: email.from.address }) : (email.snippet ?? '')}
				maxLines={1}
			/>
		</gridLayout>
		<stackLayout col="1" orientation="horizontal" verticalAlignment="top">
			<label class="subtle date" text={email.date.toLocaleDateString()} ontap={ontoggle} />
			<gridLayout
				class="star"
				accessible
				accessibilityRole={AccessibilityRole.Button}
				accessibilityLabel={text(email.starred ? 'email.unstar' : 'email.star')}
				ontap={() => attempt(() => changeMessages([email.id], { starred: !email.starred }))}
			>
				<Icon i={email.starred ? 'star' : 'regular/star'} size={18} class={email.starred ? 'warning' : ''} />
			</gridLayout>
		</stackLayout>
	</gridLayout>

	{#if expanded}
		<gridLayout
			columns="auto, auto, *"
			class="recipients"
			accessible
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel={text('email.details')}
			ontap={() => attempt(showDetails)}
		>
			<label col="0" class="subtle recipient-names" text={text('ThreadMessage.to_line', { names: recipientNames })} maxLines={1} />
			<Icon col="1" i="caret-down" size={12} verticalAlignment="middle" marginLeft={6} />
		</gridLayout>
		{#if email.labels.length}<LabelChips ids={email.labels} margin="0 20 8 20" />{/if}

		{#if unsent}
			<gridLayout columns="auto, *" class="note">
				<Icon col="0" i="clock" size={14} verticalAlignment="middle" />
				<label col="1" class="subtle note-text" text={text('email.mobile.unsent')} />
			</gridLayout>
		{/if}
		{#if verification?.level == 'warning'}
			<label class="warning" text={verification.text} textWrap />
		{:else if verification?.level == 'unknown'}
			<gridLayout columns="auto, *" class="note">
				<Icon col="0" i="circle-info" size={14} verticalAlignment="middle" />
				<label col="1" class="subtle note-text" text={verification.text} textWrap />
			</gridLayout>
		{/if}

		{#if hasInvitation(email)}<Invitation {email} />{/if}

		<MessageBody {email} />

		{#if listed.length}<AttachmentList attachments={listed} margin="8 20" />{/if}

		<wrapLayout class="actions">
			{@render button('reply', text('email.reply'), () => onreply(false))}
			{#if hasOthers}{@render button('reply-all', text('email.reply_all'), () => onreply(true))}{/if}
			{@render button('share', text('email.forward'), onforward)}
		</wrapLayout>
	{/if}
</stackLayout>

<style>
	.ThreadMessage {
		border-top-width: 1;
		border-top-color: var(--border-alt-color);
		padding: 6 0;
	}

	.names {
		padding: 8 12 0 20;
	}

	.from {
		font-weight: bold;
		color: var(--fg-strong);
	}

	.date {
		padding: 10 0 8 0;
	}

	.star {
		padding: 9 20 8 12;
	}

	.recipients {
		padding: 2 20 8 20;
	}

	.recipient-names {
		max-width: 280;
	}

	.note {
		padding: 0 20 8 20;
	}

	.note-text {
		margin-left: 8;
	}

	.warning {
		margin: 0 20 8 20;
		padding: 10 14;
		border-radius: 8;
		background-color: var(--bg-warning);
	}

	.actions {
		margin: 4 12 8 20;
	}

	.action {
		margin: 4 8 4 0;
		padding: 9 14;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 8;
	}

	.action-label {
		margin-left: 8;
		font-size: 15;
	}
</style>
