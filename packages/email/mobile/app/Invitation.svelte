<script lang="ts">
	import { answerLater, getInvitation, invitationPeople, invitationTime, pendingAnswer } from '@axium/email/client/invitations';
	import type { InvitationAnswer } from '@axium/email/client/invitations';
	import { invitationAnswers, type Email, type Invitation } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import type { IconData } from '@axium/mobile/icons';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import locationDot from '@axium/mobile/icons/regular/location-dot';
	import repeat from '@axium/mobile/icons/regular/repeat';
	import userGroup from '@axium/mobile/icons/regular/user-group';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { store, sync } from './store.svelte';

	const { email }: { email: Email } = $props();

	let invitation = $state.raw<Invitation | null>(null);

	/** Answers are shown right away, even when they can't be sent yet */
	const answered = $derived.by(() => {
		void store.mailbox;
		return pendingAnswer(sync, email.id) ?? invitation?.status;
	});

	const people = $derived(
		invitation
			? invitationPeople(invitation)
					.map(({ name, answer }) => `${name}: ${answer}`)
					.join('\n')
			: ''
	);

	async function load(): Promise<void> {
		try {
			invitation = await getInvitation(email.id);
		} catch (error) {
			console.debug('Could not load the event of a message:', error);
		}
	}

	$effect(() => {
		void load();
	});

	async function answer(status: InvitationAnswer): Promise<void> {
		await answerLater(sync, email.id, status);
		if (!pendingAnswer(sync, email.id)) await load();
	}
</script>

{#snippet detail(icon: IconData, value: string)}
	<gridLayout rows="auto" columns="30, *" class="detail">
		<Icon col="0" {icon} size={15} horizontalAlignment="left" verticalAlignment="top" marginTop={3} />
		<label col="1" text={value} textWrap />
	</gridLayout>
{/snippet}

{#if invitation}
	<stackLayout class="Invitation">
		<label class="subtle" text={text(`Invitation.${invitation.kind}`)} />
		<label class={invitation.kind == 'cancel' ? 'summary canceled' : 'summary'} text={invitation.summary} textWrap />
		{@render detail(clock, invitationTime(invitation))}
		{#if invitation.recurrence}{@render detail(repeat, invitation.recurrence)}{/if}
		{#if invitation.location}{@render detail(locationDot, invitation.location)}{/if}
		{#if people}{@render detail(userGroup, people)}{/if}
		{#if invitation.isOutdated}{@render detail(calendar, text('Invitation.outdated'))}{/if}

		{#if invitation.canAnswer}
			<gridLayout rows="auto" columns="auto, auto, auto, auto, *" marginTop={8}>
				<label col="0" text={text('Invitation.going')} verticalAlignment="middle" marginRight={8} />
				{#each invitationAnswers as status, i}
					<button
						col={i + 1}
						class={answered == status ? 'answer chosen' : 'answer'}
						text={text(`Invitation.answer.${status}`)}
						ontap={() => attempt(() => answer(status))}
					/>
				{/each}
			</gridLayout>
		{/if}
	</stackLayout>
{/if}

<style>
	.Invitation {
		margin: 4 20 12 20;
		padding: 14;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 12;
	}

	.summary {
		margin: 2 0 6 0;
		font-size: 18;
		font-weight: bold;
		color: var(--fg-strong);
	}

	.canceled {
		text-decoration: line-through;
	}

	.detail {
		padding: 4 0;
	}

	.answer {
		margin-right: 6;
		padding: 0 12;
		height: 38;
		border-radius: 19;
		border-width: 1;
		border-color: var(--border-accent-color);
		background-color: transparent;
	}

	.chosen {
		background-color: var(--bg-accent);
		color: var(--fg-strong);
	}
</style>
