<script lang="ts">
	import {
		attendeeStatuses,
		formatEventSpan,
		type AttendeeStatus,
		type Reminders as ReminderTimes,
		type ZonedEvent,
	} from '@axium/calendar/common';
	import { recurrenceText } from '@axium/calendar/client/recurrence';
	import { answerEvent, invitationOf, setReminders } from '@axium/calendar/client/sync';
	import { remindersOf } from '@axium/calendar/reminders';
	import type { SyncStore } from '@axium/client/sync';
	import { backgroundColor } from '@axium/mobile/color';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import type { IconData } from '@axium/mobile/icons';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import pencil from '@axium/mobile/icons/pencil';
	import bell from '@axium/mobile/icons/regular/bell';
	import blockQuote from '@axium/mobile/icons/regular/block-quote';
	import calendarIcon from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import locationDot from '@axium/mobile/icons/regular/location-dot';
	import repeat from '@axium/mobile/icons/regular/repeat';
	import userGroup from '@axium/mobile/icons/regular/user-group';
	import { attempt, copyText } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import { editEvent, eventMenu, openMap } from './actions';
	import Reminders from './Reminders.svelte';
	import { currentUser, eventColor, permissionsFor, preferences } from './store.svelte';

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

	const invitation = $derived(invitationOf(source, currentUser().id));
	const defaultReminders = $derived(remindersOf({ ...source, reminders: null }, currentUser().id, preferences.calendar));

	let answering = $state<AttendeeStatus | null>(null);

	async function answer(status: AttendeeStatus): Promise<void> {
		if (answering || invitation?.status == status) return;
		answering = status;
		await attempt(() => answerEvent(sync, source.id, currentUser().id, status));
		answering = null;
	}

	/** How long after the last change reminders are saved */
	const saveDelay = Temporal.Duration.from({ seconds: 2 });

	let unsaved = $state.raw<{ id: string; reminders: ReminderTimes | null }>();
	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	function changeReminders(reminders: ReminderTimes | null): void {
		unsaved = { id: source.id, reminders };
		clearTimeout(saveTimer);
		saveTimer = setTimeout(saveReminders, saveDelay.total('milliseconds'));
	}

	async function saveReminders(): Promise<void> {
		clearTimeout(saveTimer);
		const change = unsaved;
		if (!change) return;
		await attempt(() => setReminders(sync, change.id, change.reminders));
		if (unsaved == change) unsaved = undefined;
	}

	onDestroy(saveReminders);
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

			{#if invitation}
				{const answered = $derived(answering ?? invitation.status)}
				<gridLayout rows="auto" columns="44, auto, auto, auto, *" class="detail">
					<label col="1" colSpan="4" class="subtle" text={text('calendar.answer.title')} verticalAlignment="top" />
					{#each attendeeStatuses.filter(status => status != 'needs-action') as status, i}
						<button
							col={i + 1}
							class={answered == status ? 'answer chosen' : 'answer'}
							text={text(`calendar.answer.${status}`)}
							isEnabled={!answering}
							ontap={() => answer(status)}
						/>
					{/each}
				</gridLayout>
			{/if}

			{#if source.attendees.length}
				<gridLayout rows="auto" columns="44, *" class="detail">
					<Icon col="0" icon={userGroup} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={2} />
					<stackLayout col="1">
						{#each source.attendees as attendee (attendee.email)}
							<label text={attendee.name || attendee.email} textWrap />
							<label
								class="subtle attendee-detail"
								text={[
									attendee.isOrganizer && text('calendar.organizer'),
									attendee.name && attendee.email,
									text(`calendar.status.${attendee.status}`),
								]
									.filter(Boolean)
									.join(', ')}
								textWrap
							/>
						{/each}
					</stackLayout>
				</gridLayout>
			{/if}

			<gridLayout rows="auto" columns="44, *" class="detail">
				<Icon col="0" icon={bell} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={14} />
				<stackLayout col="1">
					<Reminders
						reminders={unsaved ? unsaved.reminders : source.reminders}
						isAllDay={source.isAllDay}
						defaults={defaultReminders}
						onchange={changeReminders}
					/>
				</stackLayout>
			</gridLayout>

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

	.answer {
		padding: 8 16;
		margin: 24 8 0 0;
	}

	.chosen {
		background-color: var(--bg-accent);
		color: var(--fg-strong);
	}

	.link {
		color: var(--fg-accent);
	}

	.attendee-detail {
		margin-bottom: 8;
	}
</style>
