<script lang="ts">
	import type { Occurrence } from '@axium/calendar/client/occurrences';
	import { Calendar, firstDayOfWeek, startOfWeek, weekDaysFor } from '@axium/calendar/common';
	import type { AccessControl } from '@axium/core';
	import { AccessControlConfig } from '@axium/core';
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import DeviceSyncOffer from '@axium/mobile/components/DeviceSyncOffer';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import IconButton from '@axium/mobile/components/IconButton';
	import LoadStatus from '@axium/mobile/components/LoadStatus';
	import NavigationBar from '@axium/mobile/components/NavigationBar';
	import Sharing from '@axium/mobile/components/Sharing';
	import plus from '@axium/mobile/icons/plus';
	import calendarDay from '@axium/mobile/icons/regular/calendar-day';
	import calendarDays from '@axium/mobile/icons/regular/calendar-days';
	import calendarWeek from '@axium/mobile/icons/regular/calendar-week';
	import calendars from '@axium/mobile/icons/regular/calendars';
	import list from '@axium/mobile/icons/regular/list-ul';
	import { Loader } from '@axium/mobile/loader.svelte';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import * as userPreferences from '@axium/client/preferences';
	import { attempt, errorMessage, pickDate, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, Application, ApplicationSettings, type ScrollView } from '@nativescript/core';
	import { flushSync, onDestroy, untrack } from 'svelte';
	import pkg from '../../package.json' with { type: 'json' };
	import { importFiles } from './actions';
	import CalendarEditor from './CalendarEditor.svelte';
	import Calendars from './Calendars.svelte';
	import { deviceSync } from './deviceSync.svelte';
	import EventEditor from './EventEditor.svelte';
	import EventView from './EventView.svelte';
	import MonthGrid from './MonthGrid.svelte';
	import Schedule from './Schedule.svelte';
	import { savedContext, showsReminders, updateReminders } from './reminders.svelte';
	import { requested, screens } from './screens.svelte';
	import { currentUser, findEvent, openCalendars, preferences, store } from './store.svelte';
	import { calendarSync, pullCalendars } from './sync';
	import type { ScaleEventData } from './pager';
	import TimeGrid from './TimeGrid.svelte';

	const { account }: { account: AccountInfo } = $props();

	const sync = calendarSync(account);
	const accessConfig = AccessControlConfig.parse(pkg.axium.access_controls.calendars);

	const views = ['schedule', 'day', 'week', 'month'] as const;
	type View = (typeof views)[number];

	const viewKey = 'calendar.view';
	const hourHeightKey = 'calendar.hour_height';
	const viewIcons = { schedule: list, day: calendarDay, week: calendarWeek, month: calendarDays };
	const firstDay = firstDayOfWeek();

	const savedView = ApplicationSettings.getString(viewKey, 'week') as View;

	let view = $state<View>(views.includes(savedView) ? savedView : 'week'),
		now = $state.raw(Temporal.Now.zonedDateTimeISO(store.timeZone)),
		date = $state.raw(Temporal.Now.plainDateISO()),
		/** The day the schedule is scrolled to */
		scrolledTo = $state.raw(Temporal.Now.plainDateISO());

	const today = $derived(now.toPlainDate());
	const shownDate = $derived(view == 'schedule' ? scrolledTo : view == 'week' ? startOfWeek(date, firstDay) : date);

	const title = $derived(
		shownDate.toLocaleString(undefined, shownDate.year == today.year ? { month: 'long' } : { month: 'short', year: 'numeric' })
	);

	const steps = { day: { days: 1 }, week: { weeks: 1 }, month: { months: 1 } };

	/** The days that start the page before, the shown one and the one after */
	const pages = $derived.by((): Temporal.PlainDate[] => {
		if (view == 'schedule') return [];
		const first = view == 'week' ? startOfWeek(date, firstDay) : view == 'month' ? date.with({ day: 1 }) : date;
		return [first.subtract(steps[view]), first, first.add(steps[view])];
	});

	let hourHeight = $state(ApplicationSettings.getNumber(hourHeightKey, 56));

	/** Where the hours are scrolled to, starting a little before now */
	const scroll = { offset: Math.max(0, now.hour - 2) * untrack(() => hourHeight), views: new Set<ScrollView>(), isZooming: false };

	/** Where the fingers were at the last change while pinching */
	let lastFocus: number | undefined;

	/** Changes the height of the hours, keeping the time that is pinched around between the fingers. */
	function zoom({ object: pager, factor, focus }: ScaleEventData): void {
		const shownView = [...scroll.views].find(view => Math.abs(view.getLocationRelativeTo(pager)?.x ?? Infinity) < 1);
		if (!shownView) return;
		scroll.isZooming = true;
		const { y: top } = shownView.getLocationRelativeTo(pager);
		const height = Math.min(Math.max(hourHeight * factor, 24), 240);
		const end = height * 24 - shownView.getActualSize().height;
		const offset = ((scroll.offset + (lastFocus ?? focus) - top) * height) / hourHeight - (focus - top);
		scroll.offset = Math.min(Math.max(offset, 0), Math.max(end, 0));
		lastFocus = focus;
		hourHeight = height;
	}

	function endZoom(): void {
		scroll.isZooming = false;
		lastFocus = undefined;
		ApplicationSettings.setNumber(hourHeightKey, hourHeight);
	}

	function setView(selected: View): void {
		if (selected == view) {
			showDay(today);
			return;
		}
		if (view == 'schedule') date = scrolledTo;
		else if (selected == 'schedule') scrolledTo = date;
		view = selected;
		ApplicationSettings.setString(viewKey, selected);
	}

	function showDay(day: Temporal.PlainDate): void {
		// the schedule scrolls whenever it gets a new object, even for the same day
		date = Temporal.PlainDate.from(day.toString());
		scrolledTo = date;
	}

	function openDay(day: Temporal.PlainDate): void {
		setView('day');
		showDay(day);
	}

	async function chooseDay(): Promise<void> {
		const day = await pickDate(view == 'schedule' ? scrolledTo : date);
		if (day) showDay(day);
	}

	function open({ event, source }: Occurrence): void {
		screens.push({ kind: 'event', id: source.id, start: event.start.epochMilliseconds });
	}

	/** Creates an event on the shown day, which is today at the next half hour when that is shown. */
	function create(): void {
		const isToday = view == 'day' ? date.equals(today) : pages.length == 0 || !pages[1] || isShown(today);
		const start = isToday
			? undefined
			: (view == 'day' ? date : pages[1]).toZonedDateTime({ timeZone: store.timeZone, plainTime: '09:00' });
		screens.push({ kind: 'editor', id: null, initial: start && { start } });
	}

	function isShown(day: Temporal.PlainDate): boolean {
		const [, first, next] = pages;
		return Temporal.PlainDate.compare(day, first) >= 0 && Temporal.PlainDate.compare(day, next) < 0;
	}

	async function loadPreferences(): Promise<void> {
		try {
			preferences.calendar = await userPreferences.get(account.userId, 'calendar');
			preferences.isLoaded = true;
		} catch (thrown) {
			console.warn('Could not load calendar preferences:', errorMessage(thrown));
		}
	}

	/** Brings the calendars up to date, keeping the saved ones when that fails, such as offline. */
	const loader = new Loader(async () => {
		await Promise.all([pullCalendars(account), loadPreferences()]);
		shown.refresh();
		await deviceSync.run(sync);
	});

	function close(): void {
		screens.pop();
	}

	const shown = openCalendars(account);

	const saved = savedContext(account.userId);
	if (saved) {
		preferences.calendar = saved.preferences;
		preferences.isLoaded = true;
	}

	let timer: ReturnType<typeof setTimeout>;
	function tick(): void {
		clearTimeout(timer);
		now = Temporal.Now.zonedDateTimeISO(store.timeZone);
		timer = setTimeout(tick, 60_000 - (now.second * 1000 + now.millisecond));
	}
	tick();

	/** Catches up on time that passed while the app was in the background. */
	function resume(): void {
		if (Temporal.Now.timeZoneId() != store.timeZone) shown.refresh();
		tick();
	}

	/** Gets an event a link opened, which may be newer than the last sync. */
	async function loadLinked(id: string): Promise<void> {
		await loader.run();
		if (!findEvent(id)) toast(text('calendar.open_missing'));
	}

	$effect(() => {
		const id = requested.eventId;
		if (!id) return;
		untrack(() => {
			requested.eventId = null;
			void loadLinked(id);
		});
	});

	$effect(() => {
		const { files } = requested;
		if (!files.length || !store.ready) return;
		untrack(() => {
			requested.files = [];
			void attempt(() => importFiles(sync, files));
		});
	});

	let reminderTimer: ReturnType<typeof setTimeout>;

	/** Schedules reminders again after changes, once there are no more for a moment. */
	$effect(() => {
		const { isLoaded, calendar } = preferences;
		const timeZone = account.preferences.time_zone ?? 'UTC';
		void [store.version, showsReminders()];
		clearTimeout(reminderTimer);
		if (!isLoaded || !store.ready) return;
		reminderTimer = setTimeout(() => updateReminders(sync, { userId: account.userId, timeZone, preferences: calendar }), 1000);
	});

	/** Closes an event or calendar that was deleted, such as on another device. */
	$effect(() => {
		const top = screens.at(-1);
		if (!top || !store.ready || loader.loading) return;
		if (top.kind == 'event' && !findEvent(top.id)) close();
		if (top.kind == 'sharing' && !store.calendars.some(calendar => calendar.id == top.id)) close();
	});

	$effect(() => {
		const day = requested.date;
		if (!day) return;
		untrack(() => {
			openDay(day);
			requested.date = null;
		});
	});

	onDestroy(shown.stop);
	onDestroy(deviceSync.follow(sync));
	onDestroy(syncWhileOpen(sync));
	onDestroy(() => clearTimeout(timer));
	onDestroy(() => clearTimeout(reminderTimer));
	Application.on(Application.resumeEvent, resume);
	onDestroy(() => Application.off(Application.resumeEvent, resume));
	void loader.run();
</script>

<gridLayout class="Calendar" rows="*, auto">
	<gridLayout row="0" rows="auto, auto, *">
		<AppHeader row="0" {title} {account} {sync} refresh={loader.run} ontitle={chooseDay}>
			<gridLayout
				class="today"
				verticalAlignment="middle"
				ontap={() => showDay(today)}
				accessible
				accessibilityRole={AccessibilityRole.Button}
				accessibilityLabel={text('calendar.today')}
			>
				<label text={String(today.day)} horizontalAlignment="center" verticalAlignment="middle" />
			</gridLayout>
			<IconButton icon={calendars} label={text('calendar.mobile.calendars')} ontap={() => screens.push({ kind: 'calendars' })} />
		</AppHeader>

		{#if store.ready}
			<DeviceSyncOffer
				row="1"
				{deviceSync}
				{sync}
				title={text('calendar.mobile.keep_on_phone')}
				hint={text('calendar.mobile.keep_on_phone_hint')}
			/>

			{#if view == 'schedule'}
				<gridLayout row="2">
					<Schedule
						{date}
						{today}
						refreshing={loader.loading}
						onrefresh={loader.run}
						onopen={open}
						onmonth={day => (scrolledTo = day)}
					/>
				</gridLayout>
			{:else}
				{#key view}
					<!-- `onpage` has to replace the pages before it returns -->
					<pager
						row="2"
						onswipeStart={() => scroll.views.forEach(view => view.scrollToVerticalOffset(scroll.offset, false))}
						onpage={event => flushSync(() => (date = pages[event.direction + 1]))}
						onscale={zoom}
						onscaleEnd={endZoom}
					>
						{#each pages as page (page.toString())}
							<gridLayout>
								{#if view == 'month'}
									<MonthGrid month={page.toPlainYearMonth()} {today} {firstDay} onday={openDay} />
								{:else}
									<TimeGrid
										days={view == 'week' ? weekDaysFor(page, firstDay) : [page]}
										{now}
										{scroll}
										{hourHeight}
										onopen={open}
										oncreate={start => screens.push({ kind: 'editor', id: null, initial: { start } })}
										onday={openDay}
									/>
								{/if}
							</gridLayout>
						{/each}
					</pager>
				{/key}
			{/if}

			<FloatingButton row="2" icon={plus} accessibilityLabel={text('calendar.new_event')} ontap={create} />
		{:else}
			<LoadStatus row="2" error={loader.error} onretry={loader.run} />
		{/if}
	</gridLayout>

	<NavigationBar
		row="1"
		destinations={views.map(id => ({ id, icon: viewIcons[id], label: text(`calendar.mobile.views.${id}`) }))}
		selected={view}
		onselect={setView}
	/>

	{#each screens as screen (screen)}
		{#if screen.kind == 'event'}
			{const source = $derived(findEvent(screen.id))}
			{#if source}
				<EventView rowSpan="2" {source} start={screen.start} {sync} onclose={close} />
			{/if}
		{:else if screen.kind == 'editor'}
			<EventEditor
				rowSpan="2"
				source={(screen.id && findEvent(screen.id)) || null}
				occurrence={screen.occurrence}
				initial={screen.initial}
				{sync}
				onclose={close}
				onsave={(id, start) => {
					close();
					const top = screens.at(-1);
					if (top?.kind == 'event') Object.assign(top, { id, start: start.epochMilliseconds });
					else if (view != 'schedule' && !isShown(start.toPlainDate())) showDay(start.toPlainDate());
				}}
			/>
		{:else if screen.kind == 'calendars'}
			<Calendars rowSpan="2" {account} {sync} onclose={close} />
		{:else if screen.kind == 'calendar'}
			<CalendarEditor
				rowSpan="2"
				calendar={store.calendars.find(calendar => calendar.id == screen.id) ?? null}
				{sync}
				onclose={close}
			/>
		{:else}
			{const calendar = $derived(store.calendars.find(calendar => calendar.id == screen.id))}
			{#if calendar}
				<Sharing
					rowSpan="2"
					item={{ ...calendar, acl: calendar.acl ?? [] }}
					itemType="calendars"
					config={accessConfig}
					user={currentUser()}
					onchange={(acl: AccessControl[]) => sync.put('calendars', { ...($state.snapshot(calendar) as Calendar), acl })}
					onclose={close}
				/>
			{/if}
		{/if}
	{/each}
</gridLayout>

<style>
	.today {
		width: 26;
		height: 26;
		border-width: 2;
		border-color: var(--fg-normal);
		border-radius: 7;
		margin: 0 8;
	}

	.today > Label {
		font-size: 12;
		font-weight: bold;
	}
</style>
