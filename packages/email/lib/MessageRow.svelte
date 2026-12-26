<script lang="ts">
	import { text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import { Icon } from '@axium/client/components';
	import {
		correspondents,
		isDeletedForever,
		isUnread,
		moveActions,
		shortDate,
		shownAccount,
		type Author,
		type BulkChanges,
	} from '@axium/email/client';
	import type { Email, Label } from '@axium/email/common';
	import LabelChip from './LabelChip.svelte';

	const {
		email,
		user,
		labels,
		selected,
		selecting,
		onopen,
		onselect,
		onchange,
		ondelete,
	}: {
		email: Email;
		user: Author;
		labels: Label[];
		selected: boolean;
		/** Whether any row is selected, which keeps the checkboxes visible */
		selecting: boolean;
		onopen(): unknown;
		onselect(event: MouseEvent): unknown;
		onchange(changes: BulkChanges): unknown;
		ondelete(): unknown;
	} = $props();

	const id = $props.id();

	const unread = $derived(isUnread(email));
	const account = $derived(shownAccount(user, email));
	const listed = $derived(email.attachments.filter(attachment => !attachment.inline));

	function onkeydown(event: KeyboardEvent) {
		if (event.key != 'Enter' || event.target != event.currentTarget) return;
		event.preventDefault();
		onopen();
	}
</script>

<div
	class={['MessageRow', unread && 'unread', selected && 'selected', selecting && 'selecting']}
	onclick={onopen}
	{onkeydown}
	role="link"
	tabindex="0"
	data-id={email.id}
	{@attach contextMenu(() => [
		{
			i: unread ? 'envelope-open' : 'envelope',
			text: unread ? text('email.mark_read') : text('email.mark_unread'),
			action: () => onchange({ read: unread }),
		},
		{
			i: email.starred ? 'regular/star' : 'star',
			text: email.starred ? text('email.unstar') : text('email.star'),
			action: () => onchange({ starred: !email.starred }),
		},
		...moveActions(user, email).map(({ icon: i, text, folder }) => ({ i, text, action: () => onchange({ folder }) })),
		{
			i: 'trash',
			danger: true,
			text: isDeletedForever(email.folder) ? text('email.delete_forever') : text('generic.delete'),
			action: ondelete,
		},
	])}
>
	<span class="select" onclick={event => event.stopPropagation()}>
		<input type="checkbox" {id} checked={selected} onclick={onselect} />
		<label for={id} class="checkbox" aria-label={text('email.select')}>
			{#if selected}<Icon i="check" --size="1.1em" />{/if}
		</label>
	</span>
	<button
		type="button"
		class="reset star"
		onclick={event => {
			event.stopPropagation();
			onchange({ starred: !email.starred });
		}}
		title={email.starred ? text('email.unstar') : text('email.star')}
	>
		<Icon i={email.starred ? 'star' : 'regular/star'} --size="16px" --fill={email.starred ? 'var(--fg-warning)' : undefined} />
	</button>
	<span class="correspondents">
		<span class="names">{correspondents(user, email)}</span>
		{#if email.conversation && email.conversation.count > 1}
			<span class="subtle count">{email.conversation.count}</span>
		{/if}
	</span>
	<span class="content">
		{#each labels.filter(label => email.labels.includes(label.id)) as label (label.id)}
			<LabelChip {label} />
		{/each}
		<span class="subject">{email.subject || text('email.no_subject')}</span>
		{#if email.snippet}
			<span class="snippet subtle">{email.snippet}</span>
		{/if}
	</span>
	{#if account}
		<span class="account subtle" title={account.address}>{account.name}</span>
	{/if}
	{#if email.verification?.result == 'fail'}
		<Icon i="triangle-exclamation" --size="14px" --fill="var(--fg-warning)" title={text('email.unverified')} />
	{/if}
	{#if listed.length}
		<Icon i="paperclip" --size="14px" title={listed.map(attachment => attachment.filename).join(', ')} />
	{/if}
	<span class="date">{shortDate(email.received)}</span>
</div>

<style>
	.MessageRow {
		display: flex;
		align-items: center;
		gap: 0.75em;
		padding: 0.6em 1em;
		border-bottom: var(--border-alt);
		cursor: pointer;
		min-width: 0;
		outline: none;

		&:hover {
			background-color: var(--bg-alt);
		}

		&:focus-visible {
			box-shadow: inset 3px 0 var(--fg-accent);
		}

		&.unread {
			font-weight: bold;
		}

		&.selected {
			background-color: var(--bg-accent);
		}
	}

	.select {
		display: inline-flex;
		flex-shrink: 0;

		label {
			width: 1.25em;
			height: 1.25em;
			border-radius: 0.35em;
			opacity: 0.35;
		}
	}

	.MessageRow:is(:hover, :focus-visible, .selecting) .select label {
		opacity: 1;
	}

	.star {
		flex-shrink: 0;
		display: inline-flex;
	}

	.correspondents {
		flex: 0 0 13em;
		min-width: 0;
		display: flex;
		align-items: baseline;
		gap: 0.5em;
	}

	.names {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.count {
		font-weight: normal;
	}

	.content {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		gap: 0.75em;
		white-space: nowrap;
	}

	.subject {
		flex-shrink: 0;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.snippet {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: normal;
	}

	.date,
	.account {
		flex-shrink: 0;
		font-size: 0.85em;
	}

	.account {
		max-width: 10em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: normal;
	}

	@media (width < 700px) {
		.MessageRow {
			flex-wrap: wrap;
			gap: 0.25em 0.75em;
		}

		.MessageRow:not(.selecting) .select {
			display: none;
		}

		.correspondents {
			flex: 1;
		}

		.content {
			flex-basis: 100%;
			order: 1;
			flex-wrap: wrap;
			gap: 0.1em 0.5em;
			overflow: hidden;
		}

		.snippet {
			flex-basis: 100%;
		}
	}
</style>
