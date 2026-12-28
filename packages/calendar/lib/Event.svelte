<script lang="ts">
	import { recurrenceText } from '@axium/calendar/client/recurrence';
	import { invitationOf } from '@axium/calendar/client/sync';
	import type { AttendeeStatus, Reminders as ReminderList, ZonedEvent } from '@axium/calendar/common';
	import { attendeeStatuses, formatEventSpan, formatEventTimes } from '@axium/calendar/common';
	import { eventToICS } from '@axium/calendar/ics/write';
	import { reminderText } from '@axium/calendar/reminders';
	import { text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import { Icon, Popover } from '@axium/client/components';
	import type { IconName } from '@axium/client/icons';
	import { colorHashHex, decodeColor, encodeColor } from '@axium/core/color';
	import { download } from 'utilium/dom';
	import Reminders from './Reminders.svelte';

	const {
		event,
		day,
		userId,
		defaultReminders,
		isOpen = false,
		onedit,
		ondelete,
		onanswer,
		onreminders,
	}: {
		event: ZonedEvent;
		userId: string;
		/** When the user is reminded of the event without reminders for it */
		defaultReminders: ReminderList;
		/** Whether to show the details right away */
		isOpen?: boolean;
		/** The day the event is drawn on, or nothing to show it in the all-day row */
		day?: Temporal.PlainDate;
		/** Left out when the user can't edit the event */
		onedit?(): unknown;
		ondelete?(): unknown;
		onanswer(status: AttendeeStatus): unknown;
		onreminders(reminders: ReminderList | null): unknown;
	} = $props();

	const id = $props.id();

	const invitation = $derived(invitationOf(event, userId));
	const reminders = $derived(event.reminders ?? defaultReminders);

	const statusIcons: Record<AttendeeStatus, IconName> = {
		'needs-action': 'circle-question',
		accepted: 'circle-check',
		declined: 'circle-xmark',
		tentative: 'circle-half-stroke',
	};

	$effect(() => {
		if (isOpen) document.getElementById(id)?.showPopover();
	});

	/** Minutes after midnight on `day`, limited to that day */
	function minuteOfDay(time: Temporal.ZonedDateTime, day: Temporal.PlainDate): number {
		const date = time.toPlainDate();
		if (Temporal.PlainDate.compare(date, day) < 0) return 0;
		if (Temporal.PlainDate.compare(date, day) > 0) return 1440;
		return time.hour * 60 + time.minute;
	}
</script>

<Popover {id} onclick={e => e.stopPropagation()}>
	{#snippet toggle()}
		{const start = $derived(day ? minuteOfDay(event.start, day) : 0)}
		{const end = $derived(day ? minuteOfDay(event.end, day) : 0)}
		<div
			class={['Event', !day && 'all-day', invitation && `invitation-${invitation.status}`]}
			style:top={day && `${start / 14.4}%`}
			style:height={day && `${Math.max(end - start, 15) / 14.4}%`}
			style="--event-color:{decodeColor(
				event.color || event.calendar!.color || encodeColor(colorHashHex(event.calendar!.name), true)
			)}"
			{@attach contextMenu(
				onedit && { i: 'pencil', text: text('Event.edit'), action: onedit },
				{
					i: 'file-export',
					text: text('Event.export'),
					action: () => download(event.summary + '.ics', eventToICS(event)),
				},
				ondelete && { i: 'trash-can', text: text('Event.delete'), action: ondelete }
			)}
		>
			<span>{event.summary}</span>
			{#if day}<span class="subtle">{formatEventTimes(event)}</span>{/if}
		</div>
	{/snippet}

	<div class="event-actions">
		{#if onedit}<button class="reset" onclick={onedit}><Icon i="pencil" /></button>{/if}
		<button class="reset" onclick={() => download(event.summary + '.ics', eventToICS(event))}><Icon i="file-export" /></button>
		{#if ondelete}<button class="reset" onclick={ondelete}><Icon i="trash-can" /></button>{/if}
		<button class="reset" command="hide-popover" commandfor={id}><Icon i="xmark" /></button>
	</div>

	<h3>{event.summary}</h3>

	<div>
		<Icon i="clock" />
		<span>{formatEventSpan(event)}</span>
	</div>

	{#if event.recurrence}
		<div>
			<Icon i="arrows-rotate" />
			<span>{recurrenceText(event)}</span>
		</div>
	{/if}

	{#if event.location}
		<div>
			<Icon i="location-dot" />
			<span>{event.location}</span>
		</div>
	{/if}

	<div>
		<Icon i="calendar" />
		<span>
			{#if event.calendar}
				{event.calendar.name}
			{:else}
				<i>Unknown Calendar</i>
			{/if}
		</span>
	</div>

	{#if event.attendees.length}
		<div class="attendees-container">
			<Icon i="user-group" />
			<div class="attendees">
				{#each event.attendees as attendee (attendee.email)}
					<div class="attendee">
						<dfn title={text(`calendar.status.${attendee.status}`)}><Icon i={statusIcons[attendee.status]} /></dfn>
						<span title={attendee.email}>{attendee.name || attendee.email}</span>
						{#if attendee.isOrganizer}<span class="subtle">{text('calendar.organizer')}</span>{/if}
					</div>
				{/each}
			</div>
		</div>
	{/if}

	{#if onedit}
		{#if reminders.length}
			<div>
				<Icon i="bell" />
				<span>{reminders.map(reminder => reminderText(reminder, event.isAllDay)).join(', ')}</span>
			</div>
		{/if}
	{:else}
		<div class="reminders-container">
			<Icon i="bell" />
			<Reminders reminders={event.reminders} isAllDay={event.isAllDay} defaults={defaultReminders} onchange={onreminders} />
		</div>
	{/if}

	{#if invitation}
		<div class="answer">
			<span>{text('calendar.answer.title')}</span>
			{#each attendeeStatuses.filter(status => status != 'needs-action') as status}
				<button class={[invitation.status == status && 'active']} onclick={() => onanswer(status)}>
					{text(`calendar.answer.${status}`)}
				</button>
			{/each}
		</div>
	{/if}

	{#if event.description}
		<div class="description">
			<Icon i="block-quote" />
			<span>{event.description}</span>
		</div>
	{/if}
</Popover>

<style>
	.Event {
		width: calc(100% - 0.5em);
		position: absolute;
		border-radius: 0.5em;
		padding: 0.25em;
		background-color: var(--event-color, var(--bg-alt));
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: flex-start;
		container-type: size;
		overflow: hidden;

		&.all-day {
			position: static;
			width: 100%;
			container-type: normal;
			padding: 0 0.25em;
			border-radius: 0.25em;
			font-size: 0.85em;
			white-space: nowrap;
			text-overflow: ellipsis;
		}

		&.invitation-needs-action,
		&.invitation-tentative {
			opacity: 0.75;
			outline: 1px dashed var(--fg-normal);
			outline-offset: -1px;
		}

		&.invitation-declined {
			opacity: 0.5;
			text-decoration: line-through;
		}

		@container (height < 2.5em) {
			.subtle {
				display: none;
			}
		}

		:global(& + :popover-open) {
			gap: 0.75em;
			padding: 1em;

			.event-actions {
				display: flex;
				align-items: center;
				justify-content: flex-end;
				gap: 0.25em;

				button {
					padding: 0.5em;
					border-radius: 0.5em;
				}
			}

			.description {
				display: flex;
				gap: 0.5em;
			}

			.description span {
				white-space: pre-wrap;
				overflow-wrap: anywhere;
				max-height: 12lh;
				overflow-y: auto;
			}

			.answer {
				display: flex;
				align-items: center;
				gap: 0.5em;

				button.active {
					background-color: var(--bg-accent);
					color: var(--fg-strong);
				}
			}

			.attendee {
				display: flex;
				align-items: center;
				gap: 0.5em;
			}
		}
	}
</style>
