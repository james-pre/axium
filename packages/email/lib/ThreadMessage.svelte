<script lang="ts">
	import { fetchAPI, text } from '@axium/client';
	import { Icon, Popover } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { mailboxText, verificationSummary } from '@axium/email/client';
	import { hasInvitation, type Email, type Label } from '@axium/email/common';
	import AttachmentList from './AttachmentList.svelte';
	import Invitation from './Invitation.svelte';
	import LabelChip from './LabelChip.svelte';
	import MessageBody from './MessageBody.svelte';

	let {
		email = $bindable(),
		expanded = $bindable(false),
		labels,
		trusted,
		ontrust,
		onreply,
		onforward,
	}: {
		email: Email;
		expanded?: boolean;
		labels: Label[];
		/** Whether remote images are shown without asking */
		trusted: boolean;
		ontrust?(address: string): unknown;
		onreply(email: Email, all: boolean): unknown;
		onforward(email: Email): unknown;
	} = $props();

	let headers = $state<string | null>();

	const verification = $derived(verificationSummary(email));
	const listed = $derived(email.attachments.filter(attachment => !attachment.inline));
	const recipients = $derived([...email.to, ...email.cc]);
	const hasOthers = $derived(recipients.length > 1 || email.replyTo.length > 1);

	$effect(() => {
		if (!expanded || email.read) return;
		fetchAPI('PATCH', 'email/:id', { read: true }, email.id).then(
			() => (email.read = true),
			error => toast('error', error)
		);
	});

	async function toggleStar(event: Event) {
		event.stopPropagation();
		try {
			const { starred } = await fetchAPI('PATCH', 'email/:id', { starred: !email.starred }, email.id);
			email.starred = starred;
		} catch (error) {
			toast('error', error);
		}
	}

	async function showHeaders() {
		try {
			({ headers } = await fetchAPI('GET', 'email/:id/headers', {}, email.id));
		} catch (error) {
			toast('error', error);
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key != 'Enter' || event.target != event.currentTarget) return;
		event.preventDefault();
		expanded = !expanded;
	}
</script>

{#snippet detail(name: string, value: string)}
	{#if value}
		<dt>{name}</dt>
		<dd>{value}</dd>
	{/if}
{/snippet}

<div class="ThreadMessage">
	<div class="header" onclick={() => (expanded = !expanded)} {onkeydown} role="button" tabindex="0" aria-expanded={expanded}>
		<strong class="from">{email.from.name || email.from.address}</strong>
		{#if expanded}
			{#if email.from.name}<span class="subtle address">{email.from.address}</span>{/if}
			{#if verification?.level == 'verified'}
				<Icon i="shield-check" --size="14px" title={verification.text} />
			{/if}
		{:else}
			<span class="snippet subtle">{email.snippet ?? ''}</span>
		{/if}
		<span class="end">
			{#each labels.filter(label => email.labels.includes(label.id)) as label (label.id)}
				<LabelChip {label} />
			{/each}
			<span class="date subtle">{expanded ? email.date.toLocaleString() : email.date.toLocaleDateString()}</span>
			<button type="button" class="reset" onclick={toggleStar} title={email.starred ? text('email.unstar') : text('email.star')}>
				<Icon i={email.starred ? 'star' : 'regular/star'} --size="16px" --fill={email.starred ? 'var(--fg-warning)' : undefined} />
			</button>
		</span>
	</div>

	{#if expanded}
		<div class="recipients subtle">
			<span class="names">
				{text('ThreadMessage.to_line', { names: recipients.map(mailbox => mailbox.name || mailbox.address).join(', ') })}
			</span>
			<Popover>
				{#snippet toggle()}
					<button type="button" class="reset" title={text('email.details')}><Icon i="caret-down" --size="14px" /></button>
				{/snippet}
				<dl>
					{@render detail(text('email.quote.from'), mailboxText(email.from))}
					{@render detail(text('ThreadMessage.reply_to'), email.replyTo.map(mailboxText).join(', '))}
					{@render detail(text('Composer.to'), email.to.map(mailboxText).join(', '))}
					{@render detail(text('Composer.cc'), email.cc.map(mailboxText).join(', '))}
					{@render detail(text('Composer.bcc'), email.bcc.map(mailboxText).join(', '))}
					{@render detail(text('ThreadMessage.delivered_to'), email.deliveredTo ?? '')}
					{@render detail(text('ThreadMessage.sent'), email.date.toLocaleString())}
					{@render detail(text('ThreadMessage.received'), email.received.toLocaleString())}
					{#if email.verification && verification}
						{const { spf, dkim, dmarc } = $derived(email.verification)}
						{@render detail(text('ThreadMessage.sender_check'), verification.text)}
						{@render detail('SPF', spf ? `${spf.result} (${spf.domain ?? ''})` : '')}
						{@render detail('DKIM', dkim.map(({ result, domain }) => `${result} (${domain ?? ''})`).join(', '))}
						{@render detail('DMARC', dmarc ?? '')}
					{/if}
				</dl>
				{#if email.verification}
					<button type="button" class="reset menu-item" onclick={showHeaders}>{text('ThreadMessage.show_headers')}</button>
				{/if}
			</Popover>
		</div>

		{#if verification?.level == 'warning'}
			<div class="warning">{verification.text}</div>
		{:else if verification?.level == 'unknown'}
			<span class="unknown icon-text subtle">
				<Icon i="circle-info" --size="14px" />
				<span>{verification.text}</span>
			</span>
		{/if}

		{#if hasInvitation(email)}<Invitation {email} />{/if}

		<MessageBody {email} {trusted} {ontrust} />

		{#if listed.length}<AttachmentList attachments={listed} />{/if}

		<div class="actions">
			<button type="button" class="icon-text" onclick={() => onreply(email, false)}>
				<Icon i="reply" />
				<span>{text('email.reply')}</span>
			</button>
			{#if hasOthers}
				<button type="button" class="icon-text" onclick={() => onreply(email, true)}>
					<Icon i="reply-all" />
					<span>{text('email.reply_all')}</span>
				</button>
			{/if}
			<button type="button" class="icon-text" onclick={() => onforward(email)}>
				<Icon i="share" />
				<span>{text('email.forward')}</span>
			</button>
		</div>
	{/if}
</div>

{#if headers !== undefined}
	<dialog class="headers" {@attach dialog => dialog.showModal()} onclose={() => (headers = undefined)}>
		<pre>{headers ?? text('ThreadMessage.no_headers')}</pre>
		<form method="dialog"><button>{text('email.close')}</button></form>
	</dialog>
{/if}

<style>
	.ThreadMessage {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
		padding: 0.75em 0;

		&:not(:last-child) {
			border-bottom: var(--border-alt);
		}
	}

	.header {
		display: flex;
		align-items: center;
		gap: 0.75em;
		min-width: 0;
		cursor: pointer;
	}

	.from {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.address,
	.snippet {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.snippet {
		flex: 1;
	}

	@media (width < 700px) {
		.address {
			display: none;
		}
	}

	.end {
		display: inline-flex;
		align-items: center;
		gap: 0.75em;
		margin-left: auto;
		flex-shrink: 0;

		button {
			display: inline-flex;
		}
	}

	.recipients {
		display: flex;
		align-items: center;
		gap: 0.5em;
		margin-top: -0.5em;

		.names {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		button {
			display: inline-flex;
		}
	}

	dl {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 0.4em 1em;
		margin: 0;
		padding: 0.75em;
		max-width: min(36em, 90vw);
	}

	dt {
		color: var(--fg-disabled);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.unknown {
		gap: 0.5em;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75em;

		.icon-text {
			gap: 0.5em;
		}
	}

	dialog.headers {
		width: min(60em, calc(100% - 2em));

		pre {
			max-height: 75dvh;
			overflow: auto;
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
	}
</style>
