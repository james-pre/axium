<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, Popover } from '@axium/client/components';
	import type { BulkChanges } from '@axium/email/client';
	import type { Email, Label } from '@axium/email/common';

	const { labels, emails, onchange }: { labels: Label[]; emails: Email[]; onchange(changes: BulkChanges): unknown } = $props();

	function isApplied(label: Label): boolean {
		return emails.length > 0 && emails.every(email => email.labels.includes(label.id));
	}
</script>

<Popover>
	{#snippet toggle()}
		<button type="button" class="reset" title={text('email.labels')}><Icon i="tags" /></button>
	{/snippet}

	{#each labels as label (label.id)}
		{const applied = $derived(isApplied(label))}
		<button
			type="button"
			class="reset menu-item"
			aria-pressed={applied}
			onclick={() => onchange(applied ? { removeLabels: [label.id] } : { addLabels: [label.id] })}
		>
			<Icon i={applied ? 'square-check' : 'regular/square'} />
			<span>{label.name}</span>
		</button>
	{:else}
		<span class="menu-header">{text('email.no_labels')}</span>
	{/each}
	<a href="/email/settings" class="menu-item">
		<Icon i="gear" />
		<span>{text('email.edit_labels')}</span>
	</a>
</Popover>

<style>
	.menu-item {
		white-space: nowrap;
	}
</style>
