<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { approvalInfo, completeGrant, type Approved } from '@axium/ai/client/approvals';
	import { downloadURL } from './sandbox.js';

	const {
		call,
		result,
		decision,
		grants,
		ondecide,
	}: {
		call: ai.ToolCall;
		/** The call's tool message, once it exists */
		result?: ai.Message;
		/** The user's choice while other calls still await one */
		decision?: ai.DecisionInit;
		/** What the user allowed tool groups for the rest of the conversation, preselected when asking */
		grants?: ai.Grants;
		ondecide?(decision: ai.Decision, approved: Approved): void;
	} = $props();

	const choices = ['deny', 'once', 'chat', 'always'] as const satisfies ai.Decision[];

	const status = $derived(result?.status ?? 'pending');

	const chosenDecision = $derived(typeof decision == 'string' ? decision : decision?.decision);

	let approval = $state<ai.ApprovalInfo>(),
		grant = $state<ai.Grant>({});

	$effect(() => {
		if (status != 'awaiting') return;
		approvalInfo(call.name)
			.then(info => {
				approval = info;
				grant = completeGrant(info, { ...grants?.[info.key], ...result?.grantRequest?.suggested });
			})
			.catch(() => (approval = undefined));
	});

	function decide(choice: ai.Decision) {
		ondecide?.(choice, {
			key: approval?.key ?? call.name,
			grant: approval?.fields.length ? $state.snapshot(grant) : undefined,
		});
	}

	const icons: Record<ai.MessageStatus, string> = {
		pending: 'spinner-third',
		done: 'check',
		error: 'xmark',
		cancelled: 'ban',
		awaiting: 'hand',
	};

	const input = $derived.by((): unknown => {
		try {
			return JSON.parse(call.arguments || '{}');
		} catch {
			return call.arguments;
		}
	});

	/** The first text in the input, e.g. the URL being read */
	const preview = $derived(input && typeof input == 'object' ? Object.values(input).find(value => typeof value == 'string') : undefined);

	/** Characters of a result shown */
	const maxShown = 4000;

	function pretty(value: string): string {
		let shown: string;
		try {
			shown = JSON.stringify(JSON.parse(value), null, 2);
		} catch {
			shown = value;
		}
		return shown.length > maxShown ? shown.slice(0, maxShown) + '\n…' : shown;
	}
</script>

<div class={['ToolCall', status]}>
	<details open={status == 'awaiting'}>
		<summary>
			<Icon i={icons[status]} --size="14px" class={status == 'pending' ? 'spin' : undefined} />
			<span class="name">{text(`ai.tool.${call.name}`, { $default: call.name })}</span>
			{#if preview}<span class="preview subtle">{preview}</span>{/if}
		</summary>
		<div class="details">
			<span class="subtle">{text('ai.tool_input')}</span>
			<pre>{typeof input == 'string' ? input : JSON.stringify(input, null, 2)}</pre>
			{#if result?.status == 'done'}
				<span class="subtle">{text('ai.tool_result')}</span>
				<pre>{pretty(result.content)}</pre>
				{#if call.name == 'view_image' && typeof preview == 'string'}
					<img class="image" src={downloadURL(result.conversationId, preview)} alt={preview} />
				{/if}
			{/if}
		</div>
	</details>

	{#if result?.status == 'error' && result.error}
		<div class="error">{result.error}</div>
	{/if}

	{#if status == 'awaiting'}
		{#if approval?.fields.length}
			<div class="grant">
				{#each approval.fields as field (field.key)}
					<label>
						<span class="subtle">{field.label}</span>
						<select bind:value={grant[field.key]}>
							{#each field.choices as choice (choice.value)}
								<option value={choice.value}>{choice.label}</option>
							{/each}
						</select>
					</label>
				{/each}
			</div>
		{/if}
		{#if result?.grantRequest?.reason}
			<p class="reason subtle">{result.grantRequest.reason}</p>
		{/if}
		<div class="approval">
			<span>{approval?.label ? text('ai.tool_awaiting_group', { group: approval.label }) : text('ai.tool_awaiting')}</span>
			{#each choices as choice}
				<button class={[choice != 'deny' && 'approve', chosenDecision == choice && 'chosen']} onclick={() => decide(choice)}>
					{text(`ai.tool_decision.${choice}`)}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.image {
		max-width: 100%;
		max-height: 24em;
		border-radius: 0.5em;
	}

	.ToolCall {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		padding: 0.5em 0.75em;
		border-radius: 0.75em;
		border: var(--border-accent);
		font-size: 0.9em;

		&.awaiting {
			border: var(--border-strong);
		}
	}

	summary {
		display: flex;
		align-items: center;
		gap: 0.5em;
		cursor: pointer;
		white-space: nowrap;
		overflow: hidden;

		.name {
			flex-shrink: 0;
		}

		.preview {
			overflow: hidden;
			text-overflow: ellipsis;
		}
	}

	.details {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
		margin-top: 0.5em;
	}

	pre {
		margin: 0 0 0.5em;
		padding: 0.5em 0.75em;
		border-radius: 0.5em;
		background-color: var(--bg-alt);
		max-height: 20em;
		overflow: auto;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.grant {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75em;

		label {
			display: flex;
			flex-direction: column;
			gap: 0.25em;
			min-width: 0;
		}

		select {
			max-width: 100%;
		}
	}

	.approval {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5em;

		span {
			flex: 1;
		}

		.chosen {
			border: var(--border-strong);
		}

		.approve {
			background-color: var(--bg-accent);
		}
	}

	.reason {
		margin: 0;
	}

	.error {
		color: var(--fg-error);
	}

	@media not (prefers-reduced-motion) {
		.ToolCall :global(.spin) {
			animation: spin 1s linear infinite;
		}
	}

	@keyframes spin {
		to {
			rotate: 360deg;
		}
	}
</style>
