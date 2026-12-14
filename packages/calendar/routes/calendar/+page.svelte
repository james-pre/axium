<script lang="ts">
	import { getEvents, toEventInit, type EventInitFormData, type EventInitProp } from '@axium/calendar/client';
	import type { Calendar, Event, ZonedEvent } from '@axium/calendar/common';
	import {
		CalendarInit,
		dateRangeFilter,
		fromRRuleDate,
		getCalPermissionsInfo,
		startOfWeek,
		toRRuleDate,
		toZonedEvent,
		weekDaysFor,
	} from '@axium/calendar/common';
	import * as Cal from '@axium/calendar/components';
	import { fetchAPI, text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import { AccessControlDialog, ColorPicker, Discovery, discovery, FormDialog, Icon, Popover } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { colorHashHex, decodeColor, encodeColor } from '@axium/core/color';
	import { rrulestr } from 'rrule';
	import { useSwipe } from 'svelte-gestures';
	import { SvelteSet } from 'svelte/reactivity';
	import * as z from 'zod';
	import './cal.css';
	import RecurrenceSelect from './RecurrenceSelect.svelte';

	const { data } = $props();

	const { user } = data.session;
	const { firstDay } = data;

	const timeZone = Temporal.Now.timeZoneId();
	const timeZoneName =
		new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts().find(part => part.type == 'timeZoneName')?.value ??
		timeZone;

	let now = $state(Temporal.Now.zonedDateTimeISO(timeZone));
	$effect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const tick = () => {
			const current = Temporal.Now.zonedDateTimeISO(timeZone);
			now = current;
			timer = setTimeout(tick, 60_000 - (current.second * 1000 + current.millisecond));
		};
		tick();
		return () => clearTimeout(timer);
	});
	const today = $derived(now.toPlainDate());
	const defaultStart = $derived(now.round({ smallestUnit: 'minute', roundingIncrement: 30, roundingMode: 'ceil' }));

	let weekStart = $state(startOfWeek(data.filter.start.toZonedDateTimeISO(timeZone).toPlainDate(), firstDay)),
		calendars = $state(data.calendars),
		events = $state<Event[]>([]);

	const weekDays = $derived(weekDaysFor(weekStart, firstDay));
	const filter = $derived(dateRangeFilter(weekStart, weekStart.add({ weeks: 1 }), timeZone));

	$effect(() => {
		for (const cal of calendars) cal.color ||= encodeColor(colorHashHex(cal.name));
		getEvents(calendars, filter).then(e => (events = e));
		calSidebar?.classList.remove('active');
	});

	function moveWeeks(weeks: number) {
		weekStart = weekStart.add({ weeks });
	}

	const hourLabels = Array.from({ length: 24 }, (_, hour) =>
		hour ? Temporal.PlainTime.from({ hour }).toLocaleString(undefined, { hour: 'numeric' }) : timeZoneName
	);

	let dialogs = $state<Record<string, HTMLDialogElement>>({}),
		hiddenCalIds = new SvelteSet<string>();

	const defaultCalendar = $derived(calendars.find(cal => cal.userId == user.id && cal.isDefault) ?? calendars[0]);

	const defaultEventInit = $derived<EventInitProp>({
		summary: '',
		isAllDay: false,
		attendees: [],
		recurrenceExcludes: [],
		recurrenceId: null,
		calId: defaultCalendar?.id ?? '',
		start: defaultStart,
		end: defaultStart.add({ hours: 1 }),
	});

	let eventInit = $state<EventInitProp>(defaultEventInit),
		eventEditId = $state<string>(),
		eventEditCalId = $state<string>();

	/** Text for a date and time input, in the time zone the calendar is shown in */
	function localText(time: Temporal.ZonedDateTime): string {
		return time.withTimeZone(timeZone).toPlainDateTime().toString({ smallestUnit: 'minute', calendarName: 'never' });
	}

	/** Moves the event to start at `start`, keeping its length */
	function setStart(start: Temporal.ZonedDateTime) {
		const length = eventInit.start.until(eventInit.end, { largestUnit: 'days' });
		eventInit.start = start;
		eventInit.end = start.add(length);
	}

	/** Ends an all-day event after `lastDay` */
	function setLastDay(lastDay: Temporal.PlainDate) {
		const end = lastDay.add({ days: 1 }).toZonedDateTime(timeZone);
		eventInit.end = Temporal.ZonedDateTime.compare(end, eventInit.start) > 0 ? end : eventInit.start.add({ days: 1 });
	}

	function setAllDay(isAllDay: boolean) {
		eventInit.isAllDay = isAllDay;
		if (isAllDay) {
			const start = eventInit.start.toPlainDate();
			const lastDay = eventInit.end.subtract({ nanoseconds: 1 }).toPlainDate();
			eventInit.start = start.toZonedDateTime(timeZone);
			setLastDay(Temporal.PlainDate.compare(lastDay, start) < 0 ? start : lastDay);
			return;
		}
		const start = eventInit.start.with({ hour: defaultStart.hour, minute: defaultStart.minute });
		eventInit.start = start;
		eventInit.end = start.add({ hours: 1 });
	}

	const defaultCalInit = {
		color: null,
	} as CalendarInit;

	let calInit = $state<CalendarInit>(defaultCalInit),
		calEditId = $state<string>();

	const visibleEvents = $derived(events.filter(event => !hiddenCalIds.has(event.calId)).map(event => toZonedEvent(event, timeZone)));

	/** Each event shown this week with the event to edit for it, which is the first for recurrences */
	const shownEvents = $derived.by(() => {
		const range = { start: filter.start.toZonedDateTimeISO(timeZone), end: filter.end.toZonedDateTimeISO(timeZone) };
		const shown: [initData: ZonedEvent, event: ZonedEvent][] = [];

		for (const event of visibleEvents) {
			if (!event.recurrence) {
				shown.push([event, event]);
				continue;
			}

			const rule = rrulestr('RRULE:' + event.recurrence, { dtstart: toRRuleDate(event.start) });
			const length = event.start.until(event.end, { largestUnit: 'days' });
			for (const date of rule.between(toRRuleDate(range.start.subtract(length)), toRRuleDate(range.end), true)) {
				const start = fromRRuleDate(date, timeZone);
				shown.push([event, { ...event, start, end: start.add(length) }]);
			}
		}

		return shown;
	});

	/** Events overlapping `day`, split into all-day events and ones at a time of day */
	function eventsOn(day: Temporal.PlainDate) {
		const dayStart = day.toZonedDateTime(timeZone);
		const dayEnd = day.add({ days: 1 }).toZonedDateTime(timeZone);
		const overlapping = shownEvents.filter(
			([, event]) =>
				Temporal.ZonedDateTime.compare(event.start, dayEnd) < 0 &&
				(Temporal.ZonedDateTime.compare(event.end, dayStart) > 0 || event.start.equals(dayStart))
		);
		return Object.groupBy(overlapping, ([, event]) => (event.isAllDay ? 'allDay' : 'timed'));
	}

	const defaultCalColor = encodeColor(colorHashHex(user.name));
	const defaultEventColor = $derived((eventInit.calendar || defaultCalendar)?.color || defaultCalColor);

	async function makeDefault(cal: Calendar) {
		const result = await fetchAPI('PATCH', 'calendars/:id', { ...cal, isDefault: true }, cal.id);
		for (const other of calendars) other.isDefault = other.userId == user.id && other.id == cal.id;
		Object.assign(cal, result);
	}

	let calSidebar = $state<HTMLDivElement>();
</script>

<svelte:head>
	<title>{text('app_name.calendar')}</title>
</svelte:head>

<div id="cal-app">
	<div id="event-init-container" class="mobile-hide">
		<button class="event-init icon-text" command="show-modal" commandfor="event-init">
			<Icon i="plus" />
			<span>{text('calendar.new_event')}</span>
		</button>
	</div>
	<div class="bar">
		<!-- desktop -->
		<button class="mobile-hide" onclick={() => (weekStart = startOfWeek(today, firstDay))}>{text('calendar.today')}</button>
		<button class="reset mobile-hide" onclick={() => moveWeeks(-1)}>
			<Icon i="chevron-left" />
		</button>
		<button class="reset mobile-hide" onclick={() => moveWeeks(1)}>
			<Icon i="chevron-right" />
		</button>

		<!-- mobile -->
		<button class="reset mobile-only icon-text" onclick={() => calSidebar?.classList.toggle('active')}><Icon i="bars" /></button>

		<!-- shared -->
		<span class="label">{weekDays[0].toLocaleString(undefined, { month: 'long', year: 'numeric' })}</span>

		<!-- mobile -->
		<button class="reset mobile-only" onclick={() => (weekStart = startOfWeek(today, firstDay))}>
			<span class="day-number today">{today.day}</span>
		</button>
		<button class="reset mobile-only icon-text" command="show-modal" commandfor="event-init"><Icon i="plus" /></button>
	</div>
	<div id="cal-sidebar" bind:this={calSidebar}>
		<Cal.Select bind:weekStart {today} {firstDay} />
		<div class="cal-sidebar-header">
			<h4>{text('calendar.list_owned')}</h4>
			<button style:display="contents" command="show-modal" commandfor="cal-init">
				<Icon i="plus" />
			</button>
		</div>
		{#each calendars.filter(cal => cal.userId == user.id) as cal (cal.id)}
			{const edit = () => {
				calEditId = cal.id;
				calInit = cal;
				document.querySelector<HTMLDialogElement>('#cal-init')!.showModal();
			}}
			<div
				class="cal-sidebar-item"
				{@attach contextMenu(
					{ i: 'pencil', text: text('calendar.edit'), action: edit },
					...(cal.isDefault ? [] : [{ i: 'star', text: text('calendar.make_default'), action: () => makeDefault(cal) }]),
					{ i: 'user-group', text: text('generic.share'), action: () => dialogs['share:' + cal.id].showModal() },
					{ i: 'trash', text: text('generic.delete'), action: () => dialogs['delete:' + cal.id].showModal() }
				)}
			>
				<span
					class="icon-text"
					role="checkbox"
					aria-checked={!hiddenCalIds.has(cal.id)}
					tabindex="0"
					onclick={() => {
						if (hiddenCalIds.has(cal.id)) hiddenCalIds.delete(cal.id);
						else hiddenCalIds.add(cal.id);
					}}
				>
					<label class="checkbox" style:--cal-color={decodeColor(cal.color || defaultCalColor)}>
						{#if !hiddenCalIds.has(cal.id)}<Icon i="check" --size="1.3em" />{/if}
					</label>
					<span>{cal.name}</span>
					{#if cal.isDefault}<span class="subtle">{text('calendar.default')}</span>{/if}
				</span>
				<Popover showToggle="hover">
					<button
						class="reset menu-item"
						command="show-modal"
						commandfor="cal-init"
						onclick={() => {
							calEditId = cal.id;
							calInit = { ...cal };
						}}
					>
						<Icon i="pencil" />
						<span>{text('calendar.edit')}</span>
					</button>
					{#if !cal.isDefault}
						<div class="menu-item" onclick={() => makeDefault(cal)}>
							<Icon i="star" />
							<span>{text('calendar.make_default')}</span>
						</div>
					{/if}
					<div class="menu-item" onclick={() => dialogs['share:' + cal.id].showModal()}>
						<Icon i="user-group" />
						<span>{text('generic.share')}</span>
					</div>
					<div class="menu-item" onclick={() => dialogs['delete:' + cal.id].showModal()}>
						<Icon i="trash" />
						<span>{text('generic.delete')}</span>
					</div>
				</Popover>
				<AccessControlDialog itemType="calendars" item={cal} bind:dialog={dialogs['share:' + cal.id]} {user} />
				<FormDialog
					bind:dialog={dialogs['delete:' + cal.id]}
					submitText={text('generic.delete')}
					submitDanger
					submit={() => fetchAPI('DELETE', 'calendars/:id', null, cal.id).then(() => calendars.splice(calendars.indexOf(cal), 1))}
				>
					<p>
						<span>{text('calendar.delete_confirm', { name: cal.name })}</span>
						<br />
						<strong>{text('generic.action_irreversible')}</strong>
					</p>
				</FormDialog>
			</div>
		{/each}
		{#if calendars.some(cal => cal.userId != user.id)}
			<div class="cal-sidebar-header">
				<h4>{text('calendar.list_shared')}</h4>
			</div>
			{#each calendars.filter(cal => cal.userId != user.id) as cal (cal.id)}
				{const { list, icon } = $derived(getCalPermissionsInfo(cal, user))}
				<dfn title={list}>
					<Icon i={icon} />
				</dfn>
			{/each}
		{/if}
	</div>
	<div
		id="cal"
		{...useSwipe(
			e => {
				if (e.detail.pointerType != 'touch') return;
				switch (e.detail.direction) {
					case 'left':
						moveWeeks(1);
						break;
					case 'right':
						moveWeeks(-1);
						break;
					case 'top':
					case 'bottom':
				}
			},
			() => ({ touchAction: 'pan-y' })
		)}
	>
		<div id="hours" class="subtle">
			{#each hourLabels as label}
				<span class="hour">{label}</span>
			{/each}
			<span class="hour empty"></span>
		</div>
		<div class="cal-content week">
			{#each weekDays as day (day.toString())}
				{const { allDay = [], timed = [] } = eventsOn(day)}
				<div class="day">
					<div class="day-header">
						<span class="day-label">
							<span class="subtle">{day.toLocaleString(undefined, { weekday: 'short' })}</span>
							<span class={['day-number', day.equals(today) && 'today']}>{day.day}</span>
						</span>
						<div class="all-day-events">
							{#each allDay as [initData, event]}
								<Cal.Event bind:eventEditId bind:eventEditCalId bind:eventInit {event} {initData} />
							{/each}
						</div>
					</div>

					<div class="day-content">
						{#each timed as [initData, event]}
							<Cal.Event bind:eventEditId bind:eventEditCalId bind:eventInit {event} {initData} {day} />
						{/each}

						{#if day.equals(today)}
							<div class="now" style:top="{(now.hour * 60 + now.minute) / 14.4}%"></div>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</div>
</div>

<FormDialog
	id="event-init"
	clearOnCancel
	cancel={() => {
		eventInit = defaultEventInit;
		eventEditId = undefined;
		eventEditCalId = undefined;
	}}
	submitText={text(eventEditId ? 'event_init.submit_edit' : 'generic.create')}
	submit={async (data: EventInitFormData) => {
		Object.assign(eventInit, data);
		const calendar = calendars.find(cal => cal.id == eventInit.calId);
		if (!calendar) throw 'Invalid calendar';
		if (!eventEditId) {
			const event: Event = await fetchAPI('PUT', 'calendars/:id/events', toEventInit(eventInit), eventInit.calId);
			event.calendar = calendar;
			events.push(event);
			return;
		}

		const event: Event = await fetchAPI('PATCH', 'events/:id', toEventInit(eventInit), eventEditId);
		event.calendar = calendar;
		const existing = events.find(e => e.id == eventEditId);
		if (!existing) console.warn('Could not find event to update');
		else Object.assign(existing, event);
		return;
	}}
>
	<input name="summary" type="text" required placeholder={text('event_init.title_placeholder')} bind:value={eventInit.summary} />
	<div class="event-times-container">
		<label for="eventInit.start"><Icon i="clock" /></label>
		<div class="event-times">
			{#if eventInit.isAllDay}
				<input
					type="date"
					id="eventInit.start"
					value={eventInit.start.toPlainDate().toString({ calendarName: 'never' })}
					onchange={e =>
						e.currentTarget.value && setStart(Temporal.PlainDate.from(e.currentTarget.value).toZonedDateTime(timeZone))}
					required
				/>
				<input
					type="date"
					id="eventInit.end"
					value={eventInit.end.subtract({ nanoseconds: 1 }).toPlainDate().toString({ calendarName: 'never' })}
					min={eventInit.start.toPlainDate().toString({ calendarName: 'never' })}
					onchange={e => e.currentTarget.value && setLastDay(Temporal.PlainDate.from(e.currentTarget.value))}
					required
				/>
			{:else}
				<input
					type="datetime-local"
					id="eventInit.start"
					value={localText(eventInit.start)}
					onchange={e =>
						e.currentTarget.value && setStart(Temporal.PlainDateTime.from(e.currentTarget.value).toZonedDateTime(timeZone))}
					required
				/>
				<input
					type="datetime-local"
					id="eventInit.end"
					value={localText(eventInit.end)}
					min={localText(eventInit.start)}
					onchange={e => {
						if (e.currentTarget.value)
							eventInit.end = Temporal.PlainDateTime.from(e.currentTarget.value).toZonedDateTime(timeZone);
					}}
					required
				/>
			{/if}
			<div class="event-time-options">
				<input
					checked={eventInit.isAllDay}
					onchange={e => setAllDay(e.currentTarget.checked)}
					id="eventInit.isAllDay:checkbox"
					type="checkbox"
				/>
				<label for="eventInit.isAllDay:checkbox" class="checkbox">
					{#if eventInit.isAllDay}<Icon i="check" --size="1.3em" />{/if}
				</label>
				<label for="eventInit.isAllDay:checkbox">{text('event_init.all_day')}</label>
				<div class="spacing"></div>
				<RecurrenceSelect bind:eventInit />
			</div>
		</div>
	</div>

	<div>
		<label for="eventInit.calId"><Icon i="calendar" /></label>
		<select id="eventInit.calId" name="calId" required bind:value={eventInit.calId}>
			{#each calendars.filter(cal => cal.userId == user.id || getCalPermissionsInfo(cal, user).perms.edit) as cal (cal.id)}
				<option value={cal.id}>{cal.name}</option>
			{/each}
		</select>
		<ColorPicker bind:value={eventInit.color} defaultValue={defaultEventColor} />
	</div>

	<div class="attendees-container">
		<label for="eventInit.attendee"><Icon i="user-group" /></label>
		<div class="attendees">
			<Discovery
				onSelect={result => {
					const { id: userId, email } =
						result.type == 'user' ? result.user : { id: null, email: z.email().safeParse(result.target).data };
					if (!userId && !email) return toast('error', text('event_init.discovery_invalid', result));
					if (!email) return toast('info', text('event_init.discovery_unsupported'));

					// @todo supports roles and also contacts
					eventInit.attendees.push({ userId, email });
				}}
				sources={[discovery.user, discovery.exact]}
				placeholder={text('event_init.discovery_placeholder')}
			/>
			{#each eventInit.attendees as attendee (attendee.email)}
				<div class="attendee">{attendee.email}</div>
			{/each}
		</div>
	</div>

	<div>
		<label for="eventInit.location"><Icon i="location-dot" /></label>
		<input
			name="location"
			id="eventInit.location"
			placeholder={text('event_init.location_placeholder')}
			bind:value={eventInit.location}
		/>
	</div>

	<div>
		<label for="eventInit.description"><Icon i="block-quote" /></label>
		<textarea
			name="description"
			id="eventInit.description"
			placeholder={text('event_init.description_placeholder')}
			bind:value={eventInit.description}></textarea>
	</div>
</FormDialog>

<FormDialog
	id="event-delete"
	submitText={text('generic.delete')}
	submitDanger
	submit={async () => {
		if (!eventEditId) throw new Error('No event to delete');
		await fetchAPI('DELETE', 'events/:id', null, eventEditId);
		const i = events.findIndex(e => e.id == eventEditId);
		if (i == -1) console.warn('Could not find event to delete');
		else events.splice(i, 1);
		eventEditId = undefined;
	}}
>
	<p>{text('event_delete.confirm')}</p>
</FormDialog>

<FormDialog
	id="cal-init"
	clearOnCancel
	cancel={() => {
		calInit = defaultCalInit;
		calEditId = undefined;
	}}
	submitText={text(calEditId ? 'calendar_init.submit_edit' : 'generic.create')}
	submit={async (data: Record<keyof CalendarInit, string>) => {
		Object.assign(calInit, data);

		if (!calEditId) {
			const cal = await fetchAPI('PUT', 'users/:id/calendars', calInit, user.id);
			calendars.push({ ...cal, acl: [] });
			return;
		}

		const cal = calendars.find(cal => cal.id == calEditId);

		const result = await fetchAPI('PATCH', 'calendars/:id', calInit, calEditId);

		if (cal) Object.assign(cal, result);
		else console.warn('Could not find calendar to update');
	}}
>
	<div>
		<label for="calInit.name">{text('calendar_init.name')}</label>
		<input id="calInit.name" bind:value={calInit.name} required />
	</div>

	<div>
		<label for="calInit.color">{text('calendar_init.color')}</label>
		<ColorPicker bind:value={calInit.color} defaultValue={defaultCalColor} />
	</div>
</FormDialog>

<style>
	textarea[name='description'] {
		field-sizing: content;
		resize: none;
		min-height: 3lh;
		max-height: 40lh;
	}
</style>
