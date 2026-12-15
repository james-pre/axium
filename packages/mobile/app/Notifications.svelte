<script lang="ts">
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Application, Utils } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import {
		connectors,
		disablePush,
		enablePush,
		isBatteryOptimized,
		isEnabled,
		onPushStatus,
		pushStatus,
		requestBatteryExemption,
	} from './push';

	let enabled = $state(isEnabled()),
		status = $state(pushStatus()),
		batteryOptimized = $state(isBatteryOptimized()),
		registered = $state.raw(Object.values(connectors())),
		busy = $state(false);

	function refresh(): void {
		enabled = isEnabled();
		batteryOptimized = isBatteryOptimized();
		registered = Object.values(connectors());
	}

	onDestroy(
		onPushStatus(value => {
			status = value;
			refresh();
		})
	);
	Application.on(Application.resumeEvent, refresh);
	onDestroy(() => Application.off(Application.resumeEvent, refresh));

	function activity(): android.app.Activity {
		return Utils.android.getCurrentActivity() as android.app.Activity;
	}

	function label(application: string): string {
		const manager = Utils.android.getApplicationContext().getPackageManager();
		try {
			return manager.getApplicationLabel(manager.getApplicationInfo(application, 0)).toString();
		} catch {
			return application;
		}
	}

	async function toggle(checked: boolean): Promise<void> {
		if (checked == enabled || busy) return;
		busy = true;
		try {
			await attempt(() => (checked ? enablePush(activity()) : disablePush()));
		} finally {
			busy = false;
			refresh();
		}
	}
</script>

<stackLayout class="card">
	<gridLayout rows="auto, auto" columns="*, auto" class="item">
		<label row="0" col="0" text={text('mobile.push.title')} />
		<label row="1" col="0" class="subtle" text={text(`mobile.push.status.${enabled ? status : 'off'}`)} textWrap={true} />
		<switch row="0" rowSpan="2" col="1" checked={enabled} isEnabled={!busy} oncheckedChange={event => toggle(event.value)} />
	</gridLayout>

	{#if enabled && batteryOptimized}
		<stackLayout class="item" ontap={() => requestBatteryExemption(activity())}>
			<label text={text('mobile.push.battery')} textWrap={true} />
			<label class="subtle" text={text('mobile.push.battery_hint')} textWrap={true} />
		</stackLayout>
	{/if}

	{#each registered as connector (connector.id)}
		<stackLayout class="item">
			<label text={label(connector.application)} />
			<label class="subtle" text={text('mobile.push.unifiedpush')} />
		</stackLayout>
	{/each}
</stackLayout>
