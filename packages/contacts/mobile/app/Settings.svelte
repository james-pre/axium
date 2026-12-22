<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { deviceSync, disableDeviceSync, enableDeviceSync, refreshDeviceSync } from './deviceSync.svelte';

	const { sync, onclose, onimport, ...rest }: { sync: SyncStore; onclose(): void; onimport(): void; [key: string]: unknown } = $props();

	let changing = $state(false);

	async function setEnabled(enabled: boolean): Promise<void> {
		if (changing || enabled == deviceSync.enabled) return;
		changing = true;
		await attempt(() => (enabled ? enableDeviceSync(sync) : disableDeviceSync(sync)));
		refreshDeviceSync();
		changing = false;
	}
</script>

<Overlay title={text('contacts.mobile.settings')} {onclose} {...rest}>
	<scrollView>
		<stackLayout>
			<label class="heading" text={text('contacts.mobile.on_phone')} />
			<gridLayout rows="auto, auto" columns="*, auto" class="row">
				<label row="0" col="0" text={text('contacts.mobile.keep_on_phone')} textWrap verticalAlignment="middle" />
				<label row="1" col="0" class="subtle" text={text('contacts.mobile.keep_on_phone_hint')} textWrap />
				<!-- made again after a change, so a refused one shows the switch as it was -->
				{#key changing}
					<switch
						rowSpan="2"
						col="1"
						marginLeft={16}
						verticalAlignment="middle"
						checked={deviceSync.enabled}
						isEnabled={!changing}
						oncheckedChange={event => void setEnabled(event.value)}
					/>
				{/key}
			</gridLayout>
			{#if deviceSync.issues.length}
				<label class="error issues" text={text('contacts.mobile.issues')} textWrap />
				{#each deviceSync.issues as issue}
					<label class="subtle issues" text={issue} textWrap />
				{/each}
			{/if}

			<gridLayout rows="auto, auto" columns="*, auto" class="row" ontap={onimport}>
				<label row="0" col="0" text={text('contacts.mobile.import')} />
				<label row="1" col="0" class="subtle" text={text('contacts.mobile.import_hint')} textWrap />
				<Icon rowSpan="2" col="1" icon={chevronRight} size={14} marginLeft={16} verticalAlignment="middle" />
			</gridLayout>
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.heading {
		margin: 8 20 4 20;
	}

	.row {
		padding: 14 20;
	}

	.issues {
		margin: 0 20 8 20;
	}
</style>
