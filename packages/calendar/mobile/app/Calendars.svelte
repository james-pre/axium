<!--
	@component
	The user's calendars, which can be shown, hidden and managed here.
-->

<script lang="ts">
	import { getCalPermissionsInfo, type Calendar } from '@axium/calendar/common';
	import type { SyncStore } from '@axium/client/sync';
	import { backgroundColor } from '@axium/mobile/color';
	import DeviceSyncSetting from '@axium/mobile/components/DeviceSyncSetting';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import check from '@axium/mobile/icons/check';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import plus from '@axium/mobile/icons/plus';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, AccessibilityState } from '@nativescript/core';
	import { calendarMenu } from './actions';
	import { deviceSync } from './deviceSync.svelte';
	import { screens } from './screens.svelte';
	import { calendarColor, currentUser, hiddenCalendars, setHidden, store } from './store.svelte';

	const { sync, onclose, ...rest }: { sync: SyncStore; onclose(): void; [key: string]: unknown } = $props();

	const own = $derived(store.calendars.filter(calendar => calendar.userId == currentUser().id));
	const shared = $derived(store.calendars.filter(calendar => calendar.userId != currentUser().id));

	/** What the user can do with a calendar shared with them */
	function access(calendar: Calendar): string {
		try {
			const { perms } = getCalPermissionsInfo({ ...calendar, acl: calendar.acl ?? [] }, currentUser());
			const granted = (['read', 'edit', 'manage'] as const).filter(name => perms[name]);
			return granted.map(name => text(`permission.calendars.${name}`)).join(', ');
		} catch {
			return '';
		}
	}
</script>

{#snippet row(calendar: Calendar, detail: string)}
	{const isShown = $derived(!hiddenCalendars.has(calendar.id))}
	{const color = $derived(backgroundColor(calendarColor(calendar)))}
	<gridLayout rows="auto" columns="*, auto" class="calendar">
		<gridLayout
			col="0"
			rows="auto"
			columns="auto, *"
			ontap={() => setHidden(calendar.id, isShown)}
			onlongPress={() => attempt(() => calendarMenu(sync, calendar, calendar.userId == currentUser().id))}
			accessible
			accessibilityRole={AccessibilityRole.Checkbox}
			accessibilityLabel={calendar.name}
			accessibilityState={isShown ? AccessibilityState.Checked : AccessibilityState.Unchecked}
		>
			<gridLayout
				col="0"
				class="check"
				style="border-color: {color}; background-color: {isShown ? color : 'transparent'}"
				verticalAlignment="middle"
			>
				{#if isShown}<Icon icon={check} size={14} horizontalAlignment="center" verticalAlignment="middle" />{/if}
			</gridLayout>
			<stackLayout col="1" verticalAlignment="middle">
				<label text={calendar.name} />
				{#if detail}<label class="subtle" text={detail} />{/if}
			</stackLayout>
		</gridLayout>
		<IconButton
			col="1"
			icon={ellipsis}
			label={text('mobile.more')}
			ontap={() => calendarMenu(sync, calendar, calendar.userId == currentUser().id)}
		/>
	</gridLayout>
{/snippet}

<Overlay title={text('calendar.mobile.calendars')} {onclose} {...rest}>
	{#snippet actions()}
		<IconButton icon={plus} label={text('calendar.mobile.new_calendar')} ontap={() => screens.push({ kind: 'calendar', id: null })} />
	{/snippet}

	<scrollView>
		<stackLayout class="Calendars">
			<label class="heading" text={text('calendar.list_owned')} />
			{#each own as calendar (calendar.id)}
				{@render row(calendar, calendar.isDefault ? text('calendar.mobile.default') : '')}
			{:else}
				<label class="subtle none" text={text('calendar.mobile.none_yet')} textWrap />
			{/each}

			{#if shared.length}
				<label class="heading" text={text('calendar.list_shared')} />
				{#each shared as calendar (calendar.id)}
					{@render row(calendar, access(calendar))}
				{/each}
			{/if}

			<stackLayout marginTop={16}>
				<DeviceSyncSetting
					{deviceSync}
					{sync}
					title={text('calendar.mobile.keep_on_phone')}
					hint={text('calendar.mobile.keep_on_phone_hint')}
				/>
			</stackLayout>
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.Calendars {
		padding-bottom: 48;
	}

	.heading {
		margin: 8 20 4 20;
	}

	.calendar {
		padding: 8 8 8 20;
	}

	.check {
		width: 24;
		height: 24;
		border-radius: 6;
		border-width: 2;
		margin-right: 16;
	}

	.none {
		margin: 8 20;
	}
</style>
