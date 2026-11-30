<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { approvalInfo, completeGrant } from '@axium/ai/client/approvals';

	let {
		id,
		allowedTools = $bindable(),
		grants = $bindable(),
		onchange,
	}: {
		/** The conversation's ID */
		id: string;
		/** Tools and tool groups the user allowed for the rest of the conversation */
		allowedTools: string[];
		/** What the user allowed tool groups for the rest of the conversation */
		grants: ai.Grants;
		/** Called after the user changes or revokes what they allowed */
		onchange?(): void;
	} = $props();

	const dialogId = $derived('ai-permissions-' + id);

	const keys = $derived([...new Set([...allowedTools, ...Object.keys(grants)])]);

	function revoke(key: string) {
		allowedTools = allowedTools.filter(allowed => allowed != key);
		const { [key]: _, ...rest } = grants;
		grants = rest;
		onchange?.();
	}

	function choose(info: ai.ApprovalInfo, field: string, value: string) {
		grants = { ...grants, [info.key]: { ...completeGrant(info, grants[info.key]), [field]: value } };
		onchange?.();
	}
</script>

{#if keys.length}
	<button
		class="reset permissions"
		command="show-modal"
		commandfor={dialogId}
		title={text('ai.permissions.title')}
		aria-label={text('ai.permissions.title')}
	>
		<Icon i="shield-check" />
	</button>
{/if}

<dialog id={dialogId}>
	<h3>{text('ai.permissions.title')}</h3>
	<p class="subtle">{text('ai.permissions.description')}</p>
	<div class="list">
		{#each keys as key (key)}
			<div class="entry">
				{#await approvalInfo(key)}
					<span class="name">{text(`ai.tool.${key}`, { $default: key })}</span>
				{:then info}
					{const grant = completeGrant(info, grants[key])}
					<span class="name">{info.label ?? text(`ai.tool.${key}`, { $default: key })}</span>
					{#each info.fields as field (field.key)}
						<label class="field">
							<span class="subtle">{field.label}</span>
							<select value={grant[field.key]} onchange={e => choose(info, field.key, e.currentTarget.value)}>
								{#each field.choices as choice (choice.value)}
									<option value={choice.value}>{choice.label}</option>
								{/each}
							</select>
						</label>
					{/each}
				{:catch}
					<span class="name">{text(`ai.tool.${key}`, { $default: key })}</span>
				{/await}
				<button class="revoke" onclick={() => revoke(key)}>{text('ai.permissions.revoke')}</button>
			</div>
		{/each}
	</div>
	<button command="close" commandfor={dialogId}>{text('generic.done')}</button>
</dialog>

<style>
	.permissions {
		display: inline-flex;
		padding: 0.25em;
	}

	dialog {
		width: 36em;

		h3 {
			margin-top: 0;
		}
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		margin-bottom: 1em;
	}

	.entry {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75em;
		padding: 0.75em;
		border-radius: 0.75em;
		background-color: var(--bg-alt);

		.name {
			flex: 1 0 100%;
			font-weight: bold;
		}

		.field {
			display: flex;
			flex: 1;
			flex-direction: column;
			gap: 0.25em;
			min-width: 10em;
		}

		.revoke {
			margin-left: auto;
		}
	}
</style>
