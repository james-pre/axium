<script lang="ts" module>
	import { SvelteMap } from 'svelte/reactivity';

	/** Calls the user opened or closed, by ID */
	const toggled = new SvelteMap<string, boolean>();
</script>

<script lang="ts">
	import { approvalInfo, completeGrant, type Approved } from '@axium/ai/client/approvals';
	import { decisions, describeCall, describeResult } from '@axium/ai/client/tools';
	import type * as ai from '@axium/ai/common';
	import Icon from '@axium/mobile/components/Icon';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import Select from '@axium/mobile/components/Select';
	import ban from '@axium/mobile/icons/ban';
	import check from '@axium/mobile/icons/check';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import chevronUp from '@axium/mobile/icons/chevron-up';
	import hand from '@axium/mobile/icons/hand';
	import xmark from '@axium/mobile/icons/xmark';
	import { text } from '@james-pre/locales';
	import RemoteImage from './RemoteImage.svelte';

	const {
		call,
		result,
		decision,
		grants,
		ondecide,
		...rest
	}: {
		call: ai.ToolCall;
		/** The call's tool message, once it exists */
		result?: ai.Message;
		/** The user's choice while other calls still await one */
		decision?: ai.DecisionInit;
		/** What the user allowed tool groups for the rest of the conversation, preselected when asking */
		grants: ai.Grants;
		ondecide(decision: ai.Decision, approved: Approved): void;
		[key: string]: unknown;
	} = $props();

	const icons = { done: check, error: xmark, cancelled: ban, awaiting: hand };

	const status = $derived(result?.status ?? 'pending');
	const isOpen = $derived(toggled.get(call.id) ?? status == 'awaiting');
	const chosen = $derived(typeof decision == 'string' ? decision : decision?.decision);
	const { input, preview } = $derived(describeCall(call));

	let approval = $state<ai.ApprovalInfo>(),
		grant = $state<ai.Grant>({});

	$effect(() => {
		approval = undefined;
		if (status != 'awaiting') return;
		const { id, name } = call;
		approvalInfo(name)
			.then(info => {
				if (id != call.id) return;
				approval = info;
				grant = completeGrant(info, { ...grants[info.key], ...result?.grantRequest?.suggested });
			})
			.catch(() => {});
	});

	function decide(choice: ai.Decision): void {
		ondecide(choice, { key: approval?.key ?? call.name, grant: approval?.fields.length ? { ...grant } : undefined });
	}
</script>

<stackLayout class={status == 'awaiting' ? 'ToolCall awaiting' : 'ToolCall'} {...rest}>
	<gridLayout columns="auto, auto, *, auto" class="summary" ontap={() => toggled.set(call.id, !isOpen)}>
		{#if status == 'pending'}
			<ProgressRing col="0" size={14} verticalAlignment="middle" />
		{:else}
			<Icon col="0" icon={icons[status]} size={14} class={status == 'error' ? 'danger' : ''} verticalAlignment="middle" />
		{/if}
		<label
			col="1"
			class="tool-name"
			text={text(`ai.tool.${call.name}` as 'ai.tool.set_timer', { $default: call.name })}
			verticalAlignment="middle"
		/>
		<label col="2" class="subtle" text={preview?.replace(/\s+/g, ' ') ?? ''} maxLines={1} verticalAlignment="middle" />
		<Icon col="3" icon={isOpen ? chevronUp : chevronDown} size={12} class="subtle" verticalAlignment="middle" marginLeft={10} />
	</gridLayout>

	{#if isOpen}
		<label class="detail-label" text={text('ai.tool_input')} />
		<label class="detail" text={input} textWrap />
		{#if result?.status == 'done'}
			<label class="detail-label" text={text('ai.tool_result')} />
			<label class="detail" text={describeResult(result.content)} textWrap />
			{#if call.name == 'view_image' && preview}
				<RemoteImage conversationId={result.conversationId} source={preview} description={preview} marginTop={8} />
			{/if}
		{/if}
	{/if}

	{#if result?.status == 'error' && result.error}
		<label class="error failure" text={result.error} textWrap />
	{/if}

	{#if status == 'awaiting'}
		{#each approval?.fields ?? [] as field (field.key)}
			<label class="detail-label" text={field.label} />
			<Select title={field.label} options={field.choices} value={grant[field.key]} onchange={value => (grant[field.key] = value)} />
		{/each}
		{#if result?.grantRequest?.reason}
			<label class="subtle failure" text={result.grantRequest.reason} textWrap />
		{/if}
		<label
			class="question"
			text={approval?.label ? text('ai.tool_awaiting_group', { group: approval.label }) : text('ai.tool_awaiting')}
			textWrap
		/>
		<gridLayout columns="*, *" rows="auto, auto" class="decisions">
			{#each decisions as choice, index}
				<button
					row={Math.floor(index / 2)}
					col={index % 2}
					class={['decision', choice == 'deny' && 'danger', chosen == choice && 'chosen'].filter(Boolean).join(' ')}
					text={text(`ai.tool_decision.${choice}`)}
					ontap={() => decide(choice)}
				/>
			{/each}
		</gridLayout>
	{/if}
</stackLayout>

<style>
	.ToolCall {
		margin-top: 8;
		padding: 10 14;
		border-radius: 10;
		background-color: var(--bg-alt);
	}

	.ToolCall.awaiting {
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.tool-name {
		margin: 0 8 0 10;
		font-size: 15;
	}

	.detail-label {
		margin: 10 0 4 0;
		font-size: 12;
		opacity: 0.69;
	}

	.detail {
		padding: 8 10;
		border-radius: 8;
		background-color: var(--bg-menu);
		font-family: monospace;
		font-size: 12;
	}

	.failure {
		margin-top: 8;
		font-size: 14;
	}

	.question {
		margin-top: 12;
		font-weight: bold;
	}

	.decisions {
		margin: 4 -4 0 -4;
	}

	.decision {
		margin: 4;
		padding: 8;
		font-size: 14;
	}

	.decision.chosen {
		background-color: var(--bg-accent);
	}
</style>
