<script lang="ts">
	import { formatEventSpan, type AttendeeStatus, type ZonedEvent } from '@axium/calendar/common';
	import { recurrenceText } from '@axium/calendar/client/recurrence';
	import type { SyncStore } from '@axium/client/sync';
	import { backgroundColor } from '@axium/mobile/color';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import type { IconData } from '@axium/mobile/icons';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import pencil from '@axium/mobile/icons/pencil';
	import blockQuote from '@axium/mobile/icons/regular/block-quote';
	import calendarIcon from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import locationDot from '@axium/mobile/icons/regular/location-dot';
	import repeat from '@axium/mobile/icons/regular/repeat';
	import userGroup from '@axium/mobile/icons/regular/user-group';
	import { attempt, copyText } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { editEvent, eventMenu, openMap } from './actions';
	import { eventColor, permissionsFor } from './store.svelte';

	const {
		source,
		start,
		sync,
		onclose,
		...rest
	}: {
		source: ZonedEvent;
		/** When the shown occurrence starts, in epoch milliseconds */
		start?: number;
		sync: SyncStore;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const event = $derived.by((): ZonedEvent => {
		if (!source.recurrence || start === undefined) return source;
		const zoned = Temporal.Instant.fromEpochMilliseconds(start).toZonedDateTimeISO(source.start.timeZoneId);
		return { ...source, start: zoned, end: zoned.add(source.start.until(source.end, { largestUnit: 'days' })) };
	});

	const canEdit = $derived(!!source.calendar && permissionsFor(source.calendar).edit);

	const statusText: Record<AttendeeStatus, string> = {
		'needs-action': text('calendar.mobile.status.needs-action'),
		accepted: text('calendar.mobile.status.accepted'),
		declined: text('calendar.mobile.status.declined'),
		tentative: text('calendar.mobile.status.tentative'),
	};
</script>

{#snippet detail(icon: IconData, value: string, action?: () => unknown, link = false)}
	<gridLayout rows="auto" columns="44, *" class="detail" ontap={() => action && attempt(action)} onlongPress={() => copyText(value)}>
		<Icon col="0" {icon} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={2} />
		<label col="1" class={link ? 'link' : ''} text={value} textWrap />
	</gridLayout>
{/snippet}

<Overlay {onclose} {...rest}>
	{#snippet actions()}
		{#if canEdit}
			<IconButton icon={pencil} label={text('Event.edit')} ontap={() => editEvent(event, source)} />
		{/if}
		<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => eventMenu(sync, event, source, onclose)} />
	{/snippet}

	<scrollView>
		<stackLayout class="EventView">
			<gridLayout rows="auto" columns="44, *" class="header">
				<stackLayout
					col="0"
					class="color"
					style="background-color: {backgroundColor(eventColor(event))}"
					horizontalAlignment="left"
					verticalAlignment="top"
				/>
				<label col="1" class="title" text={event.summary || text('calendar.mobile.untitled')} textWrap />
			</gridLayout>

			{@render detail(clock, formatEventSpan(event))}
			{#if event.recurrence}{@render detail(repeat, recurrenceText(source))}{/if}
			{#if event.location}
				{const location = $derived(event.location)}
				{@render detail(locationDot, location, () => openMap(location), true)}
			{/if}
			{#if event.calendar}{@render detail(calendarIcon, event.calendar.name)}{/if}

			{#if event.attendees.length}
				<gridLayout rows="auto" columns="44, *" class="detail">
					<Icon col="0" icon={userGroup} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={2} />
					<stackLayout col="1">
						{#each event.attendees as attendee (attendee.email)}
							<label text={attendee.name || attendee.email} textWrap />
							<label
								class="subtle attendee-detail"
								text={[attendee.name && attendee.email, statusText[attendee.status]].filter(Boolean).join(', ')}
								textWrap
							/>
						{/each}
					</stackLayout>
				</gridLayout>
			{/if}

			{#if event.description}{@render detail(blockQuote, event.description)}{/if}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.EventView {
		padding: 8 20 48 20;
	}

	.header {
		margin-bottom: 12;
	}

	.color {
		width: 20;
		height: 20;
		border-radius: 6;
		margin-top: 5;
	}

	.detail {
		padding: 10 0;
	}

	.link {
		color: var(--fg-accent);
	}

	.attendee-detail {
		margin-bottom: 8;
	}
</style>
