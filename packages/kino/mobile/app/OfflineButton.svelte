<!--
	@component
	Keeps a movie, episode, season or show on this device, and shows how much of it is.
-->

<script lang="ts">
	import type { KinoOfflineTarget } from '@axium/kino/common';
	import { offline, offlineStatus, offlineText } from '@axium/kino/offline';
	import Icon from '@axium/mobile/components/Icon';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import arrowRotateRight from '@axium/mobile/icons/arrow-rotate-right';
	import circleArrowDown from '@axium/mobile/icons/circle-arrow-down';
	import circleCheck from '@axium/mobile/icons/circle-check';
	import circleExclamation from '@axium/mobile/icons/circle-exclamation';
	import clock from '@axium/mobile/icons/clock';
	import sliders from '@axium/mobile/icons/sliders';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import ByteSize from '@james-pre/byte-size';
	import { screens } from './screens.svelte';

	const { target, name, ...rest }: { target: KinoOfflineTarget; name: string; [key: string]: unknown } = $props();

	let isPreparing = $state(false);

	const items = $derived(offline.itemsOf(target));
	const status = $derived(items.length ? offlineStatus(items) : null);
	const isPart = $derived(target.type == 'movie' || target.type == 'episode');
	const label = $derived.by(() => {
		if (isPreparing) return text('kino.offline.preparing');
		if (!status) return text('kino.offline.add');
		return status.state == 'ready' && !isPart ? text('kino.offline.some', { count: status.total }) : offlineText(status);
	});

	const icons = { ready: circleCheck, failed: circleExclamation, waiting: clock, downloading: circleArrowDown };

	async function add(): Promise<void> {
		if (isPreparing) return;
		isPreparing = true;
		try {
			const media = await offline.findMissing(target);
			if (!media.length) return toast(text('kino.offline.nothing'));
			const size = media.reduce((total, { size }) => total.add(size), ByteSize.from(0)).toLocaleString();
			const message = text('kino.offline.confirm', { count: media.length, size });
			if (!isPart && !(await confirmAction(message, text('kino.offline.confirm_action'), false))) return;
			await offline.add(media);
		} finally {
			isPreparing = false;
		}
	}

	async function remove(): Promise<void> {
		const isKept = status!.state == 'ready';
		if (isKept && !(await confirmAction(text('kino.offline.remove_confirm', { name }), text('kino.offline.remove_action')))) return;
		await offline.remove(items);
	}

	function open(): Promise<void> {
		if (!status) return add();
		return showMenu(
			{ header: status.detail ?? label },
			status.state == 'failed' && {
				icon: arrowRotateRight,
				text: text('kino.offline.retry'),
				action: () => offline.retry(items),
			},
			!isPart && { icon: circleArrowDown, text: text('kino.offline.add_rest'), action: add },
			{ icon: sliders, text: text('kino.offline.manage'), action: () => screens.push({ kind: 'offline' }) },
			{ icon: trash, danger: true, text: text('kino.offline.remove'), action: remove }
		);
	}
</script>

<gridLayout
	{...rest}
	rows="auto"
	columns="auto, auto"
	class="OfflineButton"
	horizontalAlignment="left"
	accessible
	accessibilityRole={AccessibilityRole.Button}
	accessibilityLabel={label}
	ontap={() => attempt(open)}
>
	{#if isPreparing || status?.state == 'downloading'}
		<ProgressRing col="0" value={isPreparing ? null : status!.progress} size={18} verticalAlignment="middle" marginRight={10} />
	{:else}
		<Icon
			col="0"
			icon={status ? icons[status.state] : circleArrowDown}
			size={18}
			class={status?.state == 'failed' ? 'danger' : status?.state == 'ready' ? 'accent' : ''}
			verticalAlignment="middle"
			marginRight={10}
		/>
	{/if}
	<label col="1" text={label} verticalAlignment="middle" />
</gridLayout>

<style>
	.OfflineButton {
		padding: 10 12;
	}
</style>
