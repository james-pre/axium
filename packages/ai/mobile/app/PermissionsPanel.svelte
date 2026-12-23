<script lang="ts">
	import { approvalInfo, completeGrant } from '@axium/ai/client/approvals';
	import type { Chat } from '@axium/ai/client/chat';
	import type * as ai from '@axium/ai/common';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { closeOnBack } from './screens.svelte';

	const {
		chat,
		keys,
		onclose,
		...rest
	}: {
		chat: Chat;
		/** The tools and tool groups the user allowed for the rest of the conversation */
		keys: string[];
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const { state: view } = $derived(chat);

	let approvals = $state<Record<string, ai.ApprovalInfo>>({});

	$effect(() => {
		for (const key of keys)
			approvalInfo(key)
				.then(info => (approvals[key] = info))
				.catch(() => {});
	});

	$effect(() => {
		if (!keys.length) onclose();
	});

	function revoke(key: string): void {
		view.allowedTools = view.allowedTools.filter(allowed => allowed != key);
		delete view.grants[key];
		chat.savePermissions();
	}

	function choose(info: ai.ApprovalInfo, field: string, value: string): void {
		view.grants[info.key] = { ...completeGrant(info, view.grants[info.key]), [field]: value };
		chat.savePermissions();
	}

	onDestroy(closeOnBack(() => onclose()));
</script>

<Overlay title={text('ai.permissions.title')} {onclose} {...rest}>
	<scrollView>
		<stackLayout>
			<label class="subtle description" text={text('ai.permissions.description')} textWrap />
			{#each keys as key (key)}
				{const info = $derived(approvals[key])}
				{const grant = $derived(info ? completeGrant(info, view.grants[key]) : {})}
				<stackLayout class="card">
					<gridLayout columns="*, auto">
						<label
							col="0"
							text={info?.label ?? text(`ai.tool.${key}` as 'ai.tool.set_timer', { $default: key })}
							textWrap
							verticalAlignment="middle"
						/>
						<button col="1" class="danger revoke" text={text('ai.permissions.revoke')} ontap={() => revoke(key)} />
					</gridLayout>
					{#each info?.fields ?? [] as field (field.key)}
						<label class="subtle" text={field.label} margin="12 0 4 0" />
						<Select
							title={field.label}
							options={field.choices}
							value={grant[field.key]}
							onchange={value => choose(info, field.key, value)}
						/>
					{/each}
				</stackLayout>
			{/each}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.description {
		padding: 4 20 8 20;
	}

	.revoke {
		padding: 8 14;
		font-size: 14;
	}
</style>
