<!--
	@component
	The user's calendars, which can be shown, hidden and managed here.
-->

<script lang="ts">
	import { invitationsId } from '@axium/calendar/client/sync';
	import { getCalPermissionsInfo, type Calendar } from '@axium/calendar/common';
	import type { SyncStore } from '@axium/client/sync';
	import { backgroundColor } from '@axium/mobile/color';
	import type { AccountInfo } from '@axium/mobile/account';
	import AppPreferences from '@axium/mobile/components/AppPreferences';
	import DeviceSyncSetting from '@axium/mobile/components/DeviceSyncSetting';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import check from '@axium/mobile/icons/check';
	import fileImport from '@axium/mobile/icons/file-import';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import plus from '@axium/mobile/icons/plus';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, AccessibilityState } from '@nativescript/core';
	import { calendarMenu, chooseImport } from './actions';
	import { deviceSync } from './deviceSync.svelte';
	import { setShowsReminders, showsReminders } from './reminders.svelte';
	import { screens } from './screens.svelte';
	import { calendarColor, currentUser, hiddenCalendars, preferences, setHidden, store } from './store.svelte';

	const {
		account,
		sync,
		onclose,
		...rest
	}: {
		account: AccountInfo;
		sync: SyncStore;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const own = $derived(store.calendars.filter(calendar => calendar.userId == currentUser().id));
	const shared = $derived(store.calendars.filter(calendar => calendar.userId != currentUser().id && calendar.id != invitationsId));
	const invitations = $derived(store.calendars.find(calendar => calendar.id == invitationsId));

	function openMenu(calendar: Calendar): void {
		if (calendar.id != invitationsId) void calendarMenu(sync, calendar, calendar.userId == currentUser().id);
	}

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
			onlongPress={() => attempt(() => openMenu(calendar))}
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
		{#if calendar.id != invitationsId}
			<IconButton col="1" icon={ellipsis} label={text('mobile.more')} ontap={() => openMenu(calendar)} />
		{/if}
	</gridLayout>
{/snippet}

<Overlay title={text('calendar.mobile.calendars')} {onclose} {...rest}>
	{#snippet actions()}
		<IconButton icon={fileImport} label={text('calendar.import.title')} ontap={() => attempt(() => chooseImport(sync))} />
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

			{#if invitations}
				<stackLayout marginTop={16}>{@render row(invitations, '')}</stackLayout>
			{/if}

			<label class="heading notifications" text={text('calendar.mobile.notifications')} />
			<stackLayout class="preferences">
				<AppPreferences userId={account.userId} appId="calendar" onsave={saved => (preferences.calendar = saved)} />
			</stackLayout>

			<stackLayout marginTop={16}>
				<DeviceSyncSetting
					{deviceSync}
					{sync}
					title={text('calendar.mobile.keep_on_phone')}
					hint={text('calendar.mobile.keep_on_phone_hint')}
				/>
				{#if deviceSync.enabled}
					<gridLayout rows="auto, auto" columns="*, auto" class="setting">
						<label row="0" col="0" text={text('calendar.mobile.remind_here')} textWrap verticalAlignment="middle" />
						<label row="1" col="0" class="subtle" text={text('calendar.mobile.remind_here_hint')} textWrap />
						<switch
							rowSpan="2"
							col="1"
							marginLeft={16}
							verticalAlignment="middle"
							checked={showsReminders()}
							oncheckedChange={event => setShowsReminders(event.value)}
						/>
					</gridLayout>
				{/if}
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

	.notifications {
		margin-top: 24;
	}

	.preferences {
		padding: 0 20;
	}

	.setting {
		padding: 14 20;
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
