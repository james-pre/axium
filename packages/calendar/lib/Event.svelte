<script lang="ts">
	import type { EventInitProp } from '@axium/calendar/client';
	import type { ZonedEvent } from '@axium/calendar/common';
	import { eventToICS, formatEventSpan, formatEventTimes, toRRuleDate } from '@axium/calendar/common';
	import { text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import { Icon, Popover } from '@axium/client/components';
	import { colorHashHex, decodeColor, encodeColor } from '@axium/core/color';
	import { rrulestr } from 'rrule';
	import { download } from 'utilium/dom';

	let {
		event,
		day,
		eventEditId = $bindable(),
		eventEditCalId = $bindable(),
		eventInit = $bindable(),
		initData = event,
	}: {
		event: ZonedEvent;
		/** The day the event is drawn on, or nothing to show it in the all-day row */
		day?: Temporal.PlainDate;
		eventInit: EventInitProp;
		eventEditId?: string;
		eventEditCalId?: string;
		initData?: ZonedEvent;
	} = $props();

	const id = $props.id();

	/** Minutes after midnight on `day`, limited to that day */
	function minuteOfDay(time: Temporal.ZonedDateTime, day: Temporal.PlainDate): number {
		const date = time.toPlainDate();
		if (Temporal.PlainDate.compare(date, day) < 0) return 0;
		if (Temporal.PlainDate.compare(date, day) > 0) return 1440;
		return time.hour * 60 + time.minute;
	}

	const recurrence = $derived(
		!event.recurrence ? '' : rrulestr('RRULE:' + event.recurrence, { dtstart: toRRuleDate(event.start) }).toText()
	);
</script>

<Popover {id} onclick={e => e.stopPropagation()}>
	{#snippet toggle()}
		{const start = day ? minuteOfDay(event.start, day) : 0,
			end = day ? minuteOfDay(event.end, day) : 0}
		<div
			class={['Event', !day && 'all-day']}
			style:top={day && `${start / 14.4}%`}
			style:height={day && `${Math.max(end - start, 15) / 14.4}%`}
			style="--event-color:{decodeColor(
				event.color || event.calendar!.color || encodeColor(colorHashHex(event.calendar!.name), true)
			)}"
			{@attach contextMenu(
				{
					i: 'pencil',
					text: text('Event.edit'),
					action() {
						eventEditId = event.id;
						eventEditCalId = event.calId;
						eventInit = initData;
						document.querySelector<HTMLDialogElement>('#event-init')!.showModal();
					},
				},
				{
					i: 'file-export',
					text: text('Event.export'),
					action: () => download(event.summary + '.ics', eventToICS(event)),
				},
				{
					i: 'trash-can',
					text: text('Event.delete'),
					action() {
						eventEditId = event.id;
						document.querySelector<HTMLDialogElement>('#event-delete')!.showModal();
					},
				}
			)}
		>
			<span>{event.summary}</span>
			{#if day}<span class="subtle">{formatEventTimes(event)}</span>{/if}
		</div>
	{/snippet}

	<div class="event-actions">
		<button
			class="reset"
			onclick={() => {
				eventEditId = event.id;
				eventEditCalId = event.calId;
				eventInit = initData;
			}}
			command="show-modal"
			commandfor="event-init"
		>
			<Icon i="pencil" />
		</button>
		<button class="reset" onclick={() => download(event.summary + '.ics', eventToICS(event))}><Icon i="file-export" /></button>
		<button class="reset" onclick={() => (eventEditId = event.id)} command="show-modal" commandfor="event-delete">
			<Icon i="trash-can" />
		</button>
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
			<span>{recurrence}</span>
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
				{#each event.attendees ?? [] as attendee (attendee.email)}
					<div class="attendee">{attendee.email}</div>
				{/each}
			</div>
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
		}
	}
</style>
