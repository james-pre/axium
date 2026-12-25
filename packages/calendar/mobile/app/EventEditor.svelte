<script lang="ts">
	import { toEventInit, type EventInitProp } from '@axium/calendar/client';
	import { needsEmail } from '@axium/calendar/client/invitations';
	import { presetKinds, presetText, recurrenceKind, recurrencePresets, recurrenceText } from '@axium/calendar/client/recurrence';
	import { editableEvent, saveEvent, updateEvent } from '@axium/calendar/client/sync';
	import { defaultReminders } from '@axium/calendar/reminders';
	import { EventInit, type AttendeeInit, type ZonedEvent } from '@axium/calendar/common';
	import type { SyncStore } from '@axium/client/sync';
	import type { UserPublic } from '@axium/core';
	import ColorPicker from '@axium/mobile/components/ColorPicker';
	import Discovery from '@axium/mobile/components/Discovery';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import type { IconData } from '@axium/mobile/icons';
	import bell from '@axium/mobile/icons/regular/bell';
	import blockQuote from '@axium/mobile/icons/regular/block-quote';
	import calendarIcon from '@axium/mobile/icons/regular/calendar';
	import clock from '@axium/mobile/icons/regular/clock';
	import envelope from '@axium/mobile/icons/regular/envelope';
	import locationDot from '@axium/mobile/icons/regular/location-dot';
	import repeat from '@axium/mobile/icons/regular/repeat';
	import userGroup from '@axium/mobile/icons/regular/user-group';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt, confirmAction, errorMessage, focusField, pickDate, pickTime } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import { type Snippet } from 'svelte';
	import RecurrenceEditor from './RecurrenceEditor.svelte';
	import Reminders from './Reminders.svelte';
	import { calendarColor, currentUser, defaultCalendar, permissionsFor, preferences, store } from './store.svelte';

	const {
		source,
		occurrence,
		initial = {},
		sync,
		onclose,
		onsave,
		...rest
	}: {
		/** The event to edit, or `null` for a new one */
		source: ZonedEvent | null;
		/** The only occurrence of `source` to change */
		occurrence?: { key: string; start: number };
		/** What a new event starts with */
		initial?: Partial<EventInitProp>;
		sync: SyncStore;
		onclose(): void;
		/** Runs with the ID and start of the saved event */
		onsave(id: string, start: Temporal.ZonedDateTime): void;
		[key: string]: unknown;
	} = $props();

	function nextHalfHour(): Temporal.ZonedDateTime {
		return Temporal.Now.zonedDateTimeISO(store.timeZone).round({ smallestUnit: 'minute', roundingIncrement: 30, roundingMode: 'ceil' });
	}

	function started(): EventInitProp {
		if (source) {
			const init = editableEvent(source);
			if (!occurrence) return init;
			const start = Temporal.Instant.fromEpochMilliseconds(occurrence.start).toZonedDateTimeISO(store.timeZone);
			return { ...init, recurrence: null, start, end: start.add(source.start.until(source.end, { largestUnit: 'days' })) };
		}
		const start = initial.start ?? nextHalfHour();
		return {
			summary: '',
			isAllDay: false,
			attendees: [],
			recurrenceExcludes: [],
			calId: defaultCalendar()?.id ?? '',
			end: start.add({ hours: 1 }),
			...initial,
			start,
		};
	}

	const init = started();

	let summary = $state(init.summary),
		location = $state(init.location ?? ''),
		description = $state(init.description ?? ''),
		isAllDay = $state(init.isAllDay),
		start = $state.raw(init.start),
		end = $state.raw(init.end),
		recurrence = $state(init.recurrence ?? ''),
		calendarId = $state(init.calId),
		color = $state(init.color ?? null),
		attendees = $state<AttendeeInit[]>(init.attendees.map(attendee => ({ ...attendee }))),
		reminders = $state.raw(init.reminders ?? null),
		sendEmails = $state(true),
		customizing = $state(false),
		saving = $state(false),
		error = $state<string | null>(null);

	const calendars = $derived(store.calendars.filter(calendar => permissionsFor(calendar).edit));
	const calendar = $derived(store.calendars.find(calendar => calendar.id == calendarId));

	const kind = $derived(recurrenceKind(recurrence, start));
	const recurrenceOptions = $derived([
		...presetKinds.map(kind => ({ value: kind as string, label: presetText(kind, start) })),
		{ value: 'custom', label: kind == 'custom' ? recurrenceText({ recurrence, start }) : text('event_init.recurrence.custom') },
	]);

	/** The last day of an all-day event, which ends at the midnight after it */
	const lastDay = $derived(isAllDay ? end.subtract({ nanoseconds: 1 }).toPlainDate() : end.toPlainDate());

	const written = () =>
		JSON.stringify([
			summary,
			location,
			description,
			isAllDay,
			String(start),
			String(end),
			recurrence,
			calendarId,
			color,
			attendees,
			reminders,
		]);
	const untouched = written();

	/** Moves the event to start at `moved`, keeping its length and how it repeats. */
	function setStart(moved: Temporal.ZonedDateTime): void {
		const length = start.until(end, { largestUnit: 'days' });
		const previousKind = kind;
		start = moved;
		end = moved.add(length);
		if (previousKind != 'custom') recurrence = recurrencePresets(moved)[previousKind];
	}

	function setAllDay(value: boolean): void {
		if (value == isAllDay) return;
		isAllDay = value;
		// reminders are at another time of day for all-day events
		reminders = null;
		if (value) {
			const last = end.subtract({ nanoseconds: 1 }).toPlainDate();
			start = start.startOfDay();
			const day = Temporal.PlainDate.compare(last, start.toPlainDate()) < 0 ? start.toPlainDate() : last;
			end = day.add({ days: 1 }).toZonedDateTime(store.timeZone);
			return;
		}
		const { hour, minute } = nextHalfHour();
		start = start.with({ hour, minute });
		end = start.add({ hours: 1 });
	}

	async function changeStartDate(): Promise<void> {
		const date = await pickDate(start.toPlainDate());
		if (date) setStart(date.toZonedDateTime({ timeZone: store.timeZone, plainTime: start.toPlainTime() }));
	}

	async function changeStartTime(): Promise<void> {
		const time = await pickTime(start.toPlainTime());
		if (time) setStart(start.withPlainTime(time));
	}

	async function changeEndDate(): Promise<void> {
		const date = await pickDate(lastDay, { minimum: start.toPlainDate() });
		if (!date) return;
		end = isAllDay
			? date.add({ days: 1 }).toZonedDateTime(store.timeZone)
			: date.toZonedDateTime({ timeZone: store.timeZone, plainTime: end.toPlainTime() });
	}

	/** Changes when the event ends, on the day after when that is before it starts. */
	async function changeEndTime(): Promise<void> {
		const time = await pickTime(end.toPlainTime());
		if (!time) return;
		const changed = end.withPlainTime(time);
		const isSameDay = end.toPlainDate().equals(start.toPlainDate());
		end = isSameDay && Temporal.ZonedDateTime.compare(changed, start) < 0 ? changed.add({ days: 1 }) : changed;
	}

	function addAttendee(target: string, user?: UserPublic): void {
		const email = user ? user.email : target;
		if (!email) throw new Error(text('event_init.discovery_unsupported'));
		if (attendees.some(attendee => attendee.email == email)) return;
		attendees.push({ userId: user?.id, email, name: user?.name });
	}

	async function save(): Promise<void> {
		if (saving) return;
		saving = true;
		error = null;
		try {
			if (!summary.trim()) throw text('calendar.mobile.title_missing');
			if (Temporal.ZonedDateTime.compare(end, start) < 0) throw text('calendar.mobile.ends_before');
			const changed: EventInitProp = {
				...init,
				summary: summary.trim(),
				location: location.trim() || null,
				description: description.trim() || null,
				isAllDay,
				start,
				end,
				recurrence: recurrence || null,
				calId: calendarId,
				color,
				attendees: $state.snapshot(attendees),
				reminders,
				sendEmails,
			};
			const result = EventInit.safeParse(toEventInit(changed));
			if (!result.success) throw result.error.issues.map(issue => issue.message).join('\n');

			const saved = source ? await updateEvent(sync, source, changed, occurrence?.key) : await saveEvent(sync, result.data);
			onsave(saved.id, start);
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			saving = false;
		}
	}

	async function close(): Promise<void> {
		if (written() != untouched && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		onclose();
	}

	function dateText(date: Temporal.PlainDate): string {
		const isThisYear = date.year == Temporal.Now.plainDateISO().year;
		return date.toLocaleString(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			...(!isThisYear && { year: 'numeric' }),
		});
	}

	function timeText(time: Temporal.ZonedDateTime): string {
		return time.toPlainTime().toLocaleString(undefined, { timeStyle: 'short' });
	}
</script>

{#snippet section(icon: IconData, content: Snippet)}
	<gridLayout rows="auto" columns="40, *" class="section">
		<Icon col="0" {icon} size={18} horizontalAlignment="left" verticalAlignment="top" marginTop={15} />
		<stackLayout col="1">{@render content()}</stackLayout>
	</gridLayout>
{/snippet}

{#snippet timeRow(label: string, date: Temporal.PlainDate, time: Temporal.ZonedDateTime, ondate: () => unknown, ontime: () => unknown)}
	<gridLayout rows="auto" columns={isAllDay ? '*' : '*, 124'} class="time-row">
		<label
			col="0"
			class="time-value"
			text={dateText(date)}
			ontap={() => attempt(ondate)}
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel="{label} {dateText(date)}"
		/>
		{#if !isAllDay}
			<label
				col="1"
				class="time-value"
				text={timeText(time)}
				ontap={() => attempt(ontime)}
				accessibilityRole={AccessibilityRole.Button}
				accessibilityLabel="{label} {timeText(time)}"
			/>
		{/if}
	</gridLayout>
{/snippet}

<Overlay title={text(source ? 'Event.edit' : 'calendar.new_event')} icon={xmark} onclose={close} {...rest}>
	{#snippet actions()}
		<button
			class="save"
			text={text(source ? 'calendar_init.submit_edit' : 'generic.create')}
			isEnabled={!saving && !!calendarId}
			opacity={saving || !calendarId ? 0.5 : 1}
			ontap={save}
		/>
	{/snippet}

	<gridLayout rows="auto, *">
		{#if error || !calendars.length}
			<label row="0" class="error problem" text={error ?? text('calendar.mobile.none_yet')} textWrap />
		{/if}
		<scrollView row="1">
			<stackLayout class="EventEditor">
				<textField
					class="summary"
					bind:text={summary}
					hint={text('event_init.title_placeholder')}
					autocapitalizationType="sentences"
					onloaded={source || init.summary ? undefined : focusField}
				/>

				{#snippet times()}
					<gridLayout rows="auto" columns="*, auto" class="all-day" ontap={() => setAllDay(!isAllDay)}>
						<label col="0" text={text('event_init.all_day')} verticalAlignment="middle" />
						<switch col="1" checked={isAllDay} oncheckedChange={event => setAllDay(event.value)} />
					</gridLayout>
					{@render timeRow(text('calendar.mobile.start'), start.toPlainDate(), start, changeStartDate, changeStartTime)}
					{@render timeRow(text('calendar.mobile.end'), lastDay, end, changeEndDate, changeEndTime)}
				{/snippet}
				{@render section(clock, times)}

				{#if !occurrence}
					{#snippet repeats()}
						<Select
							title={text('calendar.mobile.repeat')}
							options={recurrenceOptions}
							value={kind as string}
							onchange={value => {
								if (value == 'custom') customizing = true;
								else recurrence = recurrencePresets(start)[value as (typeof presetKinds)[number]];
							}}
						/>
						{#if kind == 'custom'}
							<label class="edit-custom" text={text('event_init.recurrence.custom')} ontap={() => (customizing = true)} />
						{/if}
					{/snippet}
					{@render section(repeat, repeats)}
				{/if}

				{#snippet calendarFields()}
					<gridLayout rows="auto" columns="*, auto">
						<Select
							col="0"
							title={text('calendar.mobile.calendar')}
							options={calendars.map(({ id, name }) => ({ value: id, label: name }))}
							value={calendarId}
							onchange={id => (calendarId = id)}
						/>
						<ColorPicker
							col="1"
							marginLeft={8}
							bind:value={color}
							defaultValue={calendar ? calendarColor(calendar) : '00808080'}
						/>
					</gridLayout>
				{/snippet}
				{@render section(calendarIcon, calendarFields)}

				{#snippet people()}
					<Discovery
						placeholder={text('event_init.discovery_placeholder')}
						exclude={attendees.map(({ userId }) => userId ?? null)}
						others={search =>
							EventInit.shape.attendees.element.shape.email.safeParse(search).success
								? [{ target: search, label: search, icon: envelope }]
								: []}
						onselect={addAttendee}
					/>
					{#each attendees as attendee, i (attendee.email)}
						<gridLayout rows="auto" columns="*, auto" class="attendee">
							<stackLayout col="0" verticalAlignment="middle">
								<label text={attendee.name || attendee.email} />
								{const details = $derived([
									attendee.isOrganizer && text('calendar.organizer'),
									attendee.name && attendee.email,
								])}
								{#if details.some(Boolean)}<label class="subtle" text={details.filter(Boolean).join(', ')} />{/if}
							</stackLayout>
							{#if !attendee.isOrganizer}
								<IconButton
									col="1"
									icon={xmark}
									size={16}
									label={text('calendar.mobile.remove')}
									ontap={() => attendees.splice(i, 1)}
								/>
							{/if}
						</gridLayout>
					{/each}
					{#if needsEmail(attendees)}
						{#if store.emailAddress}
							<gridLayout rows="auto" columns="*, auto" class="attendee" ontap={() => (sendEmails = !sendEmails)}>
								<label
									col="0"
									text={text('calendar.email.send', { address: store.emailAddress })}
									textWrap
									verticalAlignment="middle"
								/>
								<switch col="1" checked={sendEmails} oncheckedChange={event => (sendEmails = event.value)} />
							</gridLayout>
						{:else if store.emailAddress === null}
							<label class="subtle" text={text('calendar.email.unavailable')} textWrap />
						{/if}
					{/if}
				{/snippet}
				{@render section(userGroup, people)}

				{#snippet alerts()}
					<Reminders
						{reminders}
						{isAllDay}
						defaults={calendar?.userId == currentUser().id ? defaultReminders(isAllDay, preferences.calendar) : []}
						onchange={changed => (reminders = changed)}
					/>
				{/snippet}
				{@render section(bell, alerts)}

				{#snippet place()}
					<textField bind:text={location} hint={text('event_init.location_placeholder')} autocapitalizationType="words" />
				{/snippet}
				{@render section(locationDot, place)}

				{#snippet details()}
					<textView bind:text={description} maxLength={10_000} hint={text('event_init.description_placeholder')} />
				{/snippet}
				{@render section(blockQuote, details)}
			</stackLayout>
		</scrollView>
	</gridLayout>
</Overlay>

{#if customizing}
	<RecurrenceEditor
		{recurrence}
		{start}
		onsave={value => {
			recurrence = value;
			customizing = false;
		}}
		onclose={() => (customizing = false)}
	/>
{/if}

<style>
	.EventEditor {
		padding: 8 20 48 20;
	}

	.problem {
		padding: 8 20;
	}

	.summary {
		font-size: 20;
		margin: 0 0 16 40;
	}

	.section {
		margin-bottom: 16;
	}

	.all-day {
		padding: 4 4 4 0;
	}

	.time-row {
		margin-top: 4;
	}

	.time-value {
		padding: 12 16;
		margin-left: 0;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 8;
	}

	.time-row > .time-value + .time-value {
		margin-left: 8;
	}

	.edit-custom {
		padding: 10 4 0 4;
		color: var(--fg-accent);
		font-size: 14;
	}

	.attendee {
		padding: 8 0 0 4;
	}

	.save {
		padding: 8 16;
		margin: 0 8;
	}
</style>
