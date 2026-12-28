<!--
	@component
	Keeps a movie, episode, season or show in this browser, and shows how much of it is.
-->

<script lang="ts">
	import { text } from '@axium/client';
	import { Icon, Popover, ProgressRing } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast } from '@axium/client/toast';
	import type { KinoOfflineTarget } from '@axium/kino/common';
	import ByteSize from '@james-pre/byte-size';
	import { offline, offlineStatus, offlineText } from './offline.svelte.js';

	const { target, name }: { target: KinoOfflineTarget; name: string } = $props();

	let isPreparing = $state(false);

	const items = $derived(offline.itemsOf(target));
	const status = $derived(items.length ? offlineStatus(items) : null);
	const isPart = $derived(target.type == 'movie' || target.type == 'episode');

	async function add() {
		if (isPreparing) return;
		isPreparing = true;
		try {
			const media = await offline.findMissing(target);
			if (!media.length) return void toast('info', text('kino.offline.nothing'));
			const size = media.reduce((total, { size }) => total.add(size), ByteSize.from(0)).toLocaleString();
			const message = text('kino.offline.confirm', { count: media.length, size });
			if (!isPart && !(await confirm(message, { confirmText: text('kino.offline.confirm_action') }))) return;
			await offline.add(media);
		} catch (error) {
			toast('error', error);
		} finally {
			isPreparing = false;
		}
	}

	async function remove() {
		const isKept = status!.state == 'ready';
		if (
			isKept &&
			!(await confirm(text('kino.offline.remove_confirm', { name }), {
				confirmText: text('kino.offline.remove_action'),
				danger: true,
			}))
		)
			return;
		await offline.remove(items).catch(error => toast('error', error));
	}
</script>

{#if !offline.supported}
	<!-- This browser can't keep files -->
{:else if isPreparing}
	<span class="state icon-text">
		<ProgressRing />
		{text('kino.offline.preparing')}
	</span>
{:else if !status}
	<button class="icon-text" onclick={add}>
		<Icon i="circle-arrow-down" />
		{text('kino.offline.add')}
	</button>
{:else}
	<Popover>
		{#snippet toggle()}
			<button class={['icon-text', status.state == 'failed' && 'error']} title={status.detail}>
				{#if status.state == 'downloading'}
					<ProgressRing value={status.progress} />
				{:else}
					<Icon i={status.state == 'ready' ? 'circle-check' : status.state == 'failed' ? 'circle-exclamation' : 'clock'} />
				{/if}
				{status.state == 'ready' && !isPart ? text('kino.offline.some', { count: status.total }) : offlineText(status)}
			</button>
		{/snippet}
		{#if status.state == 'failed'}
			<button class="reset menu-item" onclick={() => offline.retry(items).catch(error => toast('error', error))}>
				<Icon i="arrow-rotate-right" />
				<span>{text('kino.offline.retry')}</span>
			</button>
		{/if}
		{#if !isPart}
			<button class="reset menu-item" onclick={add}>
				<Icon i="circle-arrow-down" />
				<span>{text('kino.offline.add_rest')}</span>
			</button>
		{/if}
		<button class="reset menu-item" onclick={remove}>
			<Icon i="trash" />
			<span>{text('kino.offline.remove')}</span>
		</button>
		<a class="menu-item" href="/kino/offline">
			<Icon i="sliders" />
			<span>{text('kino.offline.manage')}</span>
		</a>
	</Popover>
{/if}

<style>
	button.icon-text {
		font-variant-numeric: tabular-nums;
	}

	.state {
		padding: 0.4em 0.75em;
	}

	.error {
		color: var(--fg-error);
	}
</style>
