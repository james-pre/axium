<script lang="ts">
	import { toEventInit, type EventInitFormData, type EventInitProp } from '@axium/calendar/client';
	import { getEmailAddress, needsEmail } from '@axium/calendar/client/invitations';
	import { occurrencesOf, type Occurrence } from '@axium/calendar/client/occurrences';
	import {
		answerEvent,
		deleteCalendar,
		deleteEvent,
		editableEvent,
		excludeOccurrence,
		makeDefault,
		pullCalendars,
		saveCalendar,
		saveEvent,
		setReminders,
		syncedTypes,
		updateEvent,
		withInvitations,
		zonedEvents,
	} from '@axium/calendar/client/sync';
	import type { Calendar, ZonedEvent } from '@axium/calendar/common';
	import {
		CalendarInit,
		CalendarPreferences,
		dateRangeFilter,
		getCalPermissionsInfo,
		occurrenceKey,
		startOfWeek,
		weekDaysFor,
	} from '@axium/calendar/common';
	import * as Cal from '@axium/calendar/components';
	import { defaultReminders, remindersOf } from '@axium/calendar/reminders';
	import { preferences, text } from '@axium/client';
	import { contextMenu } from '@axium/client/attachments';
	import {
		AccessControlDialog,
		AppPreferencesDialog,
		ColorPicker,
		Discovery,
		discovery,
		FormDialog,
		Icon,
		Popover,
	} from '@axium/client/components';
	import { fetchAPI } from '@axium/client/requests';
	import { connect } from '@axium/client/socket';
	import { toast } from '@axium/client/toast';
	import { push, savedSyncStore } from '@axium/client/web';
	import { colorHashHex, decodeColor, encodeColor } from '@axium/core/color';
	import { snapshot } from '$app/navigation';
	import { useSwipe } from 'svelte-gestures';
	import { flushSync, untrack } from 'svelte';
	import { on } from 'svelte/events';
	import { SvelteSet } from 'svelte/reactivity';
	import * as z from 'zod';
	import './cal.css';
	import ImportDialog from './ImportDialog.svelte';
	import RecurrenceSelect from './RecurrenceSelect.svelte';
	import ScopeDialog from './ScopeDialog.svelte';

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
		calendars = $state.raw<Calendar[]>([]),
		events = $state.raw<ZonedEvent[]>([]);

	const sync = savedSyncStore(user.id, syncedTypes);

	const weekDays = $derived(weekDaysFor(weekStart, firstDay));
	const filter = $derived(dateRangeFilter(weekStart, weekStart.add({ weeks: 1 }), timeZone));

	function render(): void {
		const syncedEvents = sync.get('events');
		calendars = withInvitations(sync.get('calendars'), syncedEvents).map(cal => ({
			...cal,
			color: cal.color || encodeColor(colorHashHex(cal.name)),
		}));
		events = zonedEvents(syncedEvents, calendars, timeZone);
		eventInit.calId ||= defaultCalendar?.id ?? '';
	}

	$effect(() => {
		untrack(render);
		const stops = [sync.onChange(render), sync.onRefused(error => toast('error', error)), sync.watch()];
		connect().catch(e => console.debug('Could not connect for live updates:', e));
		pullCalendars(sync, user.id).catch(e => {
			// saved events are still shown, such as when offline
			if (!sync.ready) return toast('error', e);
			console.warn('Could not update the calendar:', e);
		});
		return () => stops.forEach(stop => stop());
	});

	let calendarPreferences = $state.raw(CalendarPreferences.parse({}));
	const loadPreferences = () =>
		preferences
			.get(user.id, 'calendar')
			.then(loaded => (calendarPreferences = loaded))
			.catch(e => console.warn('Could not load calendar preferences:', e));
	void loadPreferences();

	/** Where invitations are sent from, or `null` if the server can't send them */
	let emailAddress = $state<string | null>();
	getEmailAddress(user.id)
		.then(address => (emailAddress = address))
		.catch(e => console.warn('Could not check for invitations by email:', e));

	let canSubscribe = $state(false);

	/** Offers notifications when this browser can get them from the server but doesn't yet. */
	async function checkNotifications(): Promise<void> {
		if (!push.supported || Notification.permission == 'denied') return;
		if (Notification.permission == 'granted' && (await push.getSubscription())) return;
		const { publicKey } = await fetchAPI('GET', 'push');
		canSubscribe = !!publicKey;
	}
	checkNotifications().catch(e => console.warn('Could not check for notifications:', e));

	async function enableNotifications(): Promise<void> {
		await push.subscribe();
		canSubscribe = false;
		toast('success', text('calendar.notification.enabled'));
	}

	function permissionsFor(calendar?: Calendar): { edit: boolean; manage: boolean } {
		if (calendar?.userId == user.id) return { edit: true, manage: true };
		if (!calendar?.acl?.length) return { edit: false, manage: false };
		const { edit, manage } = getCalPermissionsInfo({ ...calendar, acl: calendar.acl }, user).perms;
		return { edit, manage };
	}

	/** Whether a link to the page is for this occurrence */
	function isLinked({ event, source }: Occurrence): boolean {
		return (
			source.id == data.linkedEvent && (!source.recurrence || event.start.epochMilliseconds == data.filter.start.epochMilliseconds)
		);
	}

	$effect(() => {
		void weekStart;
		calSidebar?.classList.remove('active');
	});

	function moveWeeks(weeks: number) {
		weekStart = weekStart.add({ weeks });
	}

	const hourLabels = Array.from({ length: 24 }, (_, hour) =>
		hour ? Temporal.PlainTime.from({ hour }).toLocaleString(undefined, { hour: 'numeric' }) : ''
	);

	const maxZoom = 8;

	let grid = $state<HTMLDivElement>()!,
		/** The height of the hours, relative to the height at which the whole day fits */
		zoom = $state(1),
		isPinching = false;

	/** Changes the zoom, moving the time at the height `from` in the window to `to` */
	function zoomTo(value: number, from: number, to: number = from): void {
		const hours = grid.querySelector('#hours')!;
		const before = hours.getBoundingClientRect();
		const position = (from - before.top) / before.height;
		flushSync(() => (zoom = Math.min(Math.max(value, 1), maxZoom)));
		const after = hours.getBoundingClientRect();
		grid.scrollTop += after.top + position * after.height - to;
	}

	/** Zooms around the middle of the shown hours. */
	function zoomBy(factor: number): void {
		const { top, bottom } = grid.getBoundingClientRect();
		zoomTo(zoom * factor, (top + bottom) / 2);
	}

	/** Zooms when pinching, or when scrolling with the control key held. */
	function zoomable(element: HTMLElement): () => void {
		let distance = 0,
			center = 0;

		function measure([first, second]: TouchList): void {
			distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
			center = (first.clientY + second.clientY) / 2;
		}

		const stops = [
			on(
				element,
				'wheel',
				event => {
					if (!event.ctrlKey) return;
					event.preventDefault();
					const lines = event.deltaMode == WheelEvent.DOM_DELTA_LINE ? 40 : 1;
					zoomTo(zoom * Math.exp((-event.deltaY * lines) / 400), event.clientY);
				},
				{ passive: false }
			),
			on(element, 'touchstart', ({ touches }) => {
				isPinching = touches.length > 1;
				if (touches.length == 2) measure(touches);
			}),
			on(
				element,
				'touchmove',
				event => {
					if (event.touches.length != 2) return;
					if (event.cancelable) event.preventDefault();
					const previous = { distance, center };
					measure(event.touches);
					zoomTo((zoom * distance) / previous.distance, previous.center, center);
				},
				{ passive: false }
			),
			on(element, 'touchend', ({ touches }) => {
				if (touches.length == 2) measure(touches);
			}),
		];
		return () => stops.forEach(stop => stop());
	}

	// keeps the zoom when reloading or coming back to the page
	snapshot({
		id: 'calendar.zoom',
		capture: () => ({ zoom, scroll: grid.scrollTop }),
		restore(saved) {
			flushSync(() => (zoom = saved.zoom));
			grid.scrollTop = saved.scroll;
		},
	});

	let dialogs = $state<Record<string, HTMLDialogElement>>({}),
		hiddenCalIds = new SvelteSet<string>();

	const defaultCalendar = $derived(
		calendars.find(cal => cal.userId == user.id && cal.isDefault) ?? calendars.find(cal => cal.userId == user.id)
	);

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
		/** The event being edited, with only one of its occurrences when there is a key for that */
		editing = $state.raw<{ source: ZonedEvent; occurrence?: string }>(),
		scopeDialog = $state<ScopeDialog>()!;

	/** Opens the form to edit an event, or only one time it happens. */
	async function editEvent({ event, source }: Occurrence): Promise<void> {
		const scope = source.recurrence ? await scopeDialog.choose(text('calendar.recurring.edit')) : 'all';
		if (!scope) return;
		editing = scope == 'one' ? { source, occurrence: occurrenceKey(event) } : { source };
		eventInit = scope == 'one' ? { ...editableEvent(event), recurrence: null, recurrenceExcludes: [] } : editableEvent(source);
		document.querySelector<HTMLDialogElement>('#event-init')!.showModal();
	}

	async function removeEvent({ event, source }: Occurrence): Promise<void> {
		const scope = source.recurrence ? await scopeDialog.choose(text('calendar.recurring.delete')) : 'all';
		if (scope == 'one') await excludeOccurrence(sync, source, occurrenceKey(event)).catch(e => toast('error', e));
		if (scope != 'all') return;
		editing = { source };
		document.querySelector<HTMLDialogElement>('#event-delete')!.showModal();
	}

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
		// reminders are at another time of day for all-day events
		eventInit.reminders = null;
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

	/** Each time an event happens this week */
	const shownEvents = $derived.by(() => {
		const range = { start: filter.start.toZonedDateTimeISO(timeZone), end: filter.end.toZonedDateTimeISO(timeZone) };
		return events.filter(event => !hiddenCalIds.has(event.calendar!.id)).flatMap(event => occurrencesOf(event, range.start, range.end));
	});

	/** Events overlapping `day`, split into all-day events and ones at a time of day */
	function eventsOn(day: Temporal.PlainDate) {
		const dayStart = day.toZonedDateTime(timeZone);
		const dayEnd = day.add({ days: 1 }).toZonedDateTime(timeZone);
		const overlapping = shownEvents.filter(
			({ event }) =>
				Temporal.ZonedDateTime.compare(event.start, dayEnd) < 0 &&
				(Temporal.ZonedDateTime.compare(event.end, dayStart) > 0 || event.start.equals(dayStart))
		);
		return Object.groupBy(overlapping, ({ event }) => (event.isAllDay ? 'allDay' : 'timed'));
	}

	const defaultCalColor = encodeColor(colorHashHex(user.name));
	const defaultEventColor = $derived(calendars.find(cal => cal.id == eventInit.calId)?.color || defaultCalColor);

	let calSidebar = $state<HTMLDivElement>();
</script>

<svelte:head>
	<title>{text('app_name.calendar')}</title>
</svelte:head>

{#snippet visibility(cal: Calendar)}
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
		{#if cal.isDefault && cal.userId == user.id}<span class="subtle">{text('calendar.default')}</span>{/if}
	</span>
{/snippet}

{#snippet eventCard(occurrence: Occurrence, day?: Temporal.PlainDate)}
	{const { edit, manage } = $derived(permissionsFor(occurrence.source.calendar))}
	<Cal.Event
		event={occurrence.event}
		{day}
		userId={user.id}
		defaultReminders={remindersOf({ ...occurrence.event, reminders: null }, user.id, calendarPreferences)}
		isOpen={isLinked(occurrence)}
		onedit={edit ? () => editEvent(occurrence) : undefined}
		ondelete={manage ? () => removeEvent(occurrence) : undefined}
		onanswer={status => answerEvent(sync, occurrence.source.id, user.id, status).catch(e => toast('error', e))}
		onreminders={reminders => setReminders(sync, occurrence.source.id, reminders).catch(e => toast('error', e))}
	/>
{/snippet}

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

		<!-- desktop -->
		<div class="zoom mobile-hide">
			<button class="reset" disabled={zoom <= 1} aria-label={text('calendar.zoom_out')} onclick={() => zoomBy(1 / 1.5)}>
				<Icon i="magnifying-glass-minus" />
			</button>
			<button class="reset" disabled={zoom >= maxZoom} aria-label={text('calendar.zoom_in')} onclick={() => zoomBy(1.5)}>
				<Icon i="magnifying-glass-plus" />
			</button>
		</div>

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
				calInit = { name: cal.name, color: cal.color };
				document.querySelector<HTMLDialogElement>('#cal-init')!.showModal();
			}}
			<div
				class="cal-sidebar-item"
				{@attach contextMenu(
					{ i: 'pencil', text: text('calendar.edit'), action: edit },
					...(cal.isDefault
						? []
						: [
								{
									i: 'star',
									text: text('calendar.make_default'),
									action: () => makeDefault(sync, cal).catch(e => toast('error', e)),
								},
							]),
					{ i: 'user-group', text: text('generic.share'), action: () => dialogs['share:' + cal.id].showModal() },
					{ i: 'trash', text: text('generic.delete'), action: () => dialogs['delete:' + cal.id].showModal() }
				)}
			>
				{@render visibility(cal)}
				<Popover showToggle="hover">
					<button
						class="reset menu-item"
						command="show-modal"
						commandfor="cal-init"
						onclick={() => {
							calEditId = cal.id;
							calInit = { name: cal.name, color: cal.color };
						}}
					>
						<Icon i="pencil" />
						<span>{text('calendar.edit')}</span>
					</button>
					{#if !cal.isDefault}
						<div class="menu-item" onclick={() => makeDefault(sync, cal).catch(e => toast('error', e))}>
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
					submit={() => deleteCalendar(sync, cal.id)}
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
				<div class="cal-sidebar-item">
					{@render visibility(cal)}
					{#if cal.acl?.length}
						{const { list, icon } = $derived(getCalPermissionsInfo({ ...cal, acl: cal.acl }, user))}
						<dfn title={list}>
							<Icon i={icon} />
						</dfn>
					{/if}
				</div>
			{/each}
		{/if}
		<button class="icon-text" command="show-modal" commandfor="event-import">
			<Icon i="file-import" />
			<span>{text('calendar.import.title')}</span>
		</button>
		{#if canSubscribe}
			<button class="icon-text" onclick={() => enableNotifications().catch(e => toast('error', e))}>
				<Icon i="bell" />
				<span>{text('calendar.notification.enable')}</span>
			</button>
		{/if}
		<AppPreferencesDialog appId="calendar" userId={user.id} schema={CalendarPreferences} onsave={loadPreferences} />
	</div>
	<div
		id="cal"
		bind:this={grid}
		style:--zoom={zoom}
		{@attach zoomable}
		{...useSwipe(
			e => {
				if (e.detail.pointerType != 'touch' || isPinching) return;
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
		<div class="hours-container subtle">
			<div class="time-zone"><span class="hour">{timeZoneName}</span></div>
			<div id="hours">
				{#each hourLabels as label}
					<span class="hour">{label}</span>
				{/each}
			</div>
		</div>
		<div class="cal-content week">
			{#each weekDays as day (day.toString())}
				{const { allDay = [], timed = [] } = $derived(eventsOn(day))}
				<div class="day">
					<div class="day-header">
						<span class="day-label">
							<span class="subtle">{day.toLocaleString(undefined, { weekday: 'short' })}</span>
							<span class={['day-number', day.equals(today) && 'today']}>{day.day}</span>
						</span>
						<div class="all-day-events">
							{#each allDay as occurrence (occurrence.source.id + occurrence.event.start.epochMilliseconds)}
								{@render eventCard(occurrence)}
							{/each}
						</div>
					</div>

					<div class="day-content">
						{#each timed as occurrence (occurrence.source.id + occurrence.event.start.epochMilliseconds)}
							{@render eventCard(occurrence, day)}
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

<ScopeDialog bind:this={scopeDialog} />

<ImportDialog {sync} calendars={calendars.filter(cal => permissionsFor(cal).edit)} calendarId={defaultCalendar?.id} />

<FormDialog
	id="event-init"
	clearOnCancel
	cancel={() => {
		eventInit = defaultEventInit;
		editing = undefined;
	}}
	submitText={text(editing ? 'event_init.submit_edit' : 'generic.create')}
	submit={async (data: EventInitFormData) => {
		Object.assign(eventInit, data);
		if (editing) await updateEvent(sync, editing.source, eventInit, editing.occurrence);
		else await saveEvent(sync, toEventInit(eventInit));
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
				{#if !editing?.occurrence}<RecurrenceSelect bind:eventInit />{/if}
			</div>
		</div>
	</div>

	<div>
		<label for="eventInit.calId"><Icon i="calendar" /></label>
		<select id="eventInit.calId" name="calId" required bind:value={eventInit.calId}>
			{#each calendars.filter(cal => permissionsFor(cal).edit) as cal (cal.id)}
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
					const name = result.type == 'user' ? result.user.name : null;
					if (!userId && !email) return toast('error', text('event_init.discovery_invalid', result));
					if (!email) return toast('info', text('event_init.discovery_unsupported'));

					// @todo supports roles and also contacts
					if (eventInit.attendees.some(attendee => attendee.email == email)) return;
					eventInit.attendees.push({ userId, email, name });
				}}
				sources={[discovery.user, discovery.exact]}
				placeholder={text('event_init.discovery_placeholder')}
			/>
			{#each eventInit.attendees as attendee (attendee.email)}
				<div class="attendee">
					<span title={attendee.email}>{attendee.name || attendee.email}</span>
					{#if attendee.isOrganizer}
						<span class="subtle">{text('calendar.organizer')}</span>
					{:else}
						<button
							type="button"
							class="reset"
							aria-label={text('calendar.mobile.remove')}
							onclick={() => (eventInit.attendees = eventInit.attendees.filter(({ email }) => email != attendee.email))}
						>
							<Icon i="xmark" />
						</button>
					{/if}
				</div>
			{/each}
			{#if needsEmail(eventInit.attendees)}
				{#if emailAddress}
					<div class="attendee">
						<input
							checked={eventInit.sendEmails ?? true}
							onchange={e => (eventInit.sendEmails = e.currentTarget.checked)}
							id="eventInit.sendEmails:checkbox"
							type="checkbox"
						/>
						<label for="eventInit.sendEmails:checkbox" class="checkbox">
							{#if eventInit.sendEmails ?? true}<Icon i="check" --size="1.3em" />{/if}
						</label>
						<label for="eventInit.sendEmails:checkbox">{text('calendar.email.send', { address: emailAddress })}</label>
					</div>
				{:else if emailAddress === null}
					<span class="subtle">{text('calendar.email.unavailable')}</span>
				{/if}
			{/if}
		</div>
	</div>

	<div class="reminders-container">
		<Icon i="bell" />
		<Cal.Reminders
			bind:reminders={eventInit.reminders}
			isAllDay={eventInit.isAllDay}
			defaults={defaultReminders(eventInit.isAllDay, calendarPreferences)}
		/>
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
		if (!editing) throw new Error('No event to delete');
		await deleteEvent(sync, editing.source.id);
		editing = undefined;
	}}
>
	<p>{text(editing?.source.recurrence ? 'calendar.recurring.delete_all_confirm' : 'event_delete.confirm')}</p>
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
		await saveCalendar(
			sync,
			user.id,
			calInit,
			calendars.find(cal => cal.id == calEditId)
		);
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
