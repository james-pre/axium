<script lang="ts">
	import { fetchAPI, text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { getInvitation, invitationPeople, invitationTime, type InvitationAnswer } from '@axium/email/client/invitations';
	import { invitationAnswers, type Email, type Invitation } from '@axium/email/common';

	const { email }: { email: Email } = $props();

	let invitation = $state.raw<Invitation | null>(null),
		answering = $state(false);

	$effect(() => {
		getInvitation(email.id).then(
			loaded => (invitation = loaded),
			error => toast('error', error)
		);
	});

	async function answer(status: InvitationAnswer): Promise<void> {
		answering = true;
		try {
			({ invitation } = await fetchAPI('PUT', 'email/:id/invitation', { status }, email.id));
		} catch (error) {
			toast('error', error);
		} finally {
			answering = false;
		}
	}
</script>

{#if invitation}
	<div class={['Invitation', invitation.kind == 'cancel' && 'canceled']}>
		<span class="icon-text subtle">
			<Icon i={invitation.kind == 'cancel' ? 'calendar-xmark' : 'calendar'} --size="14px" />
			<span>{text(`Invitation.${invitation.kind}`)}</span>
		</span>
		<strong class="summary">{invitation.summary}</strong>
		<span class="icon-text"><Icon i="clock" --size="14px" /><span>{invitationTime(invitation)}</span></span>
		{#if invitation.recurrence}
			<span class="icon-text"><Icon i="arrows-rotate" --size="14px" /><span>{invitation.recurrence}</span></span>
		{/if}
		{#if invitation.location}
			<span class="icon-text"><Icon i="location-dot" --size="14px" /><span class="location">{invitation.location}</span></span>
		{/if}

		{#if invitation.attendees.length}
			<details>
				<summary class="subtle">
					{invitationPeople(invitation)
						.map(({ name }) => name)
						.join(', ')}
				</summary>
				<ul>
					{#each invitationPeople(invitation) as person}
						<li>{person.name} <span class="subtle">{person.answer}</span></li>
					{/each}
				</ul>
			</details>
		{/if}

		{#if invitation.isOutdated}<span class="subtle">{text('Invitation.outdated')}</span>{/if}

		{#if invitation.canAnswer || invitation.eventId}
			<div class="answers">
				{#if invitation.canAnswer}
					<span>{text('Invitation.going')}</span>
					{#each invitationAnswers as status}
						<button
							type="button"
							class={[invitation.status == status && 'active']}
							aria-pressed={invitation.status == status}
							disabled={answering}
							onclick={() => answer(status)}
						>
							{text(`Invitation.answer.${status}`)}
						</button>
					{/each}
				{/if}
				{#if invitation.eventId}
					<a class="open" href="/calendar?event={invitation.eventId}&at={invitation.start.getTime()}">
						{text('Invitation.open')}
					</a>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.Invitation {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		padding: 1em;
		border: var(--border-accent);
		border-radius: 0.75em;
		max-width: 40em;

		.icon-text {
			gap: 0.75em;
			align-items: baseline;
		}

		&.canceled .summary {
			text-decoration: line-through;
		}
	}

	.summary {
		font-size: 1.15em;
		overflow-wrap: anywhere;
	}

	.location {
		overflow-wrap: anywhere;
	}

	summary {
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	ul {
		margin: 0.5em 0 0;
		padding-left: 1.5em;
	}

	.answers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5em;
		margin-top: 0.25em;

		.active {
			background-color: var(--bg-accent);
			color: var(--fg-strong);
		}

		.open {
			margin-left: auto;
		}
	}
</style>
