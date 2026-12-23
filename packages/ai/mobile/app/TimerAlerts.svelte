<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import bell from '@axium/mobile/icons/bell';
	import { text } from '@james-pre/locales';
	import timers, { finished } from './timers.svelte';

	const props: Record<string, unknown> = $props();
</script>

{#if finished.size}
	<stackLayout class="alerts" verticalAlignment="top" {...props}>
		{#each finished.values() as timer (timer.id)}
			<gridLayout rows="auto" columns="auto, *, auto" class="alert">
				<Icon col="0" icon={bell} size={22} class="accent" verticalAlignment="middle" marginRight={16} />
				<stackLayout col="1" verticalAlignment="middle">
					<label class="name" text={timer.label ?? text('ai.timer.title')} textWrap />
					<label text={timer.message ?? text('ai.timer.done')} textWrap />
				</stackLayout>
				<button
					col="2"
					class="secondary dismiss"
					verticalAlignment="middle"
					text={text('ai.timer.dismiss')}
					ontap={() => timers.dismiss(timer.id)}
				/>
			</gridLayout>
		{/each}
	</stackLayout>
{/if}

<style>
	.alerts {
		padding: 8 12;
	}

	.alert {
		margin-bottom: 8;
		padding: 14 16;
		border-radius: 16;
		border-width: 1;
		border-color: var(--border-elevated-color);
		background-color: var(--bg-menu);
	}

	.name {
		font-weight: bold;
		color: var(--fg-strong);
	}

	.dismiss {
		padding: 8 14;
		margin-left: 12;
		font-size: 14;
	}
</style>
