<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import DeviceSyncSetting from '@axium/mobile/components/DeviceSyncSetting';
	import Icon from '@axium/mobile/components/Icon';
	import Overlay from '@axium/mobile/components/Overlay';
	import chevronRight from '@axium/mobile/icons/chevron-right';
	import { text } from '@james-pre/locales';
	import { deviceSync } from './deviceSync.svelte';

	const { sync, onclose, onimport, ...rest }: { sync: SyncStore; onclose(): void; onimport(): void; [key: string]: unknown } = $props();
</script>

<Overlay title={text('contacts.mobile.settings')} {onclose} {...rest}>
	<scrollView>
		<stackLayout>
			<DeviceSyncSetting
				{deviceSync}
				{sync}
				title={text('contacts.mobile.keep_on_phone')}
				hint={text('contacts.mobile.keep_on_phone_hint')}
			/>

			<gridLayout rows="auto, auto" columns="*, auto" class="row" ontap={onimport}>
				<label row="0" col="0" text={text('contacts.mobile.import')} />
				<label row="1" col="0" class="subtle" text={text('contacts.mobile.import_hint')} textWrap />
				<Icon rowSpan="2" col="1" icon={chevronRight} size={14} marginLeft={16} verticalAlignment="middle" />
			</gridLayout>
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.row {
		padding: 14 20;
	}
</style>
