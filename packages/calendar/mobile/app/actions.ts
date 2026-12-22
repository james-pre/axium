import { deleteCalendar, deleteEvent, excludeOccurrence, makeDefault } from '@axium/calendar/client/sync';
import { eventToICS, occurrenceKey, type Calendar, type ZonedEvent } from '@axium/calendar/common';
import type { SyncStore } from '@axium/client/sync';
import { saveToDownloads, shareFile, writeCacheFile } from '@axium/mobile/files';
import fileExport from '@axium/mobile/icons/file-export';
import pencil from '@axium/mobile/icons/pencil';
import star from '@axium/mobile/icons/star';
import shareNodes from '@axium/mobile/icons/share-nodes';
import trash from '@axium/mobile/icons/trash';
import userGroup from '@axium/mobile/icons/user-group';
import { confirmAction, showMenu, toast } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { screens } from './screens.svelte';
import { permissionsFor, setHidden } from './store.svelte';

const calendarType = 'text/calendar';

function eventFile(event: ZonedEvent): { path: string; name: string } {
	const name = (event.summary || text('calendar.mobile.untitled')) + '.ics';
	return { path: writeCacheFile(name, eventToICS(event)), name };
}

async function exportEvent(event: ZonedEvent): Promise<void> {
	const { path, name } = eventFile(event);
	if (await saveToDownloads(path, name, calendarType)) toast(text('mobile.files.saved'));
}

export function openMap(location: string): void {
	const isLink = /^https?:\/\//i.test(location);
	if (!Utils.openUrl(isLink ? location : 'geo:0,0?q=' + encodeURIComponent(location))) throw new Error(text('calendar.mobile.no_app'));
}

/** Runs `one` or `all` depending on which events the user means, asking only for recurring ones. */
async function chooseScope(source: ZonedEvent, title: string, one: () => unknown, all: () => unknown): Promise<void> {
	if (!source.recurrence) {
		await all();
		return;
	}
	await showMenu(
		{ header: title },
		{ text: text('calendar.recurring.this_event'), action: one },
		{ text: text('calendar.recurring.all_events'), action: all }
	);
}

/** Opens the editor for an occurrence, or all of them. */
export function editEvent(event: ZonedEvent, source: ZonedEvent): Promise<void> {
	return chooseScope(
		source,
		text('calendar.recurring.edit'),
		() =>
			screens.push({
				kind: 'editor',
				id: source.id,
				occurrence: { key: occurrenceKey(event), start: event.start.epochMilliseconds },
			}),
		() => screens.push({ kind: 'editor', id: source.id })
	);
}

/** Deletes an occurrence, or all of them, after asking. */
export function removeEvent(sync: SyncStore, event: ZonedEvent, source: ZonedEvent, ondelete: () => void): Promise<void> {
	return chooseScope(
		source,
		text('calendar.recurring.delete'),
		async () => {
			await excludeOccurrence(sync, source, occurrenceKey(event));
			ondelete();
		},
		async () => {
			const question = source.recurrence ? text('calendar.recurring.delete_all_confirm') : text('event_delete.confirm');
			if (!(await confirmAction(question, text('generic.delete')))) return;
			await deleteEvent(sync, source.id);
			ondelete();
		}
	);
}

export function eventMenu(sync: SyncStore, event: ZonedEvent, source: ZonedEvent, ondelete: () => void): Promise<void> {
	const canDelete = event.calendar && permissionsFor(event.calendar).manage;
	return showMenu(
		{ header: event.summary || text('calendar.mobile.untitled') },
		{ icon: shareNodes, text: text('generic.share'), action: () => shareFile(eventFile(source).path, calendarType) },
		{ icon: fileExport, text: text('Event.export'), action: () => exportEvent(source) },
		canDelete && {
			icon: trash,
			text: text('Event.delete'),
			danger: true,
			action: () => removeEvent(sync, event, source, ondelete),
		}
	);
}

export function calendarMenu(sync: SyncStore, calendar: Calendar, isOwn: boolean): Promise<void> {
	const { edit, manage } = permissionsFor(calendar);
	return showMenu(
		{ header: calendar.name },
		edit && { icon: pencil, text: text('calendar.edit'), action: () => screens.push({ kind: 'calendar', id: calendar.id }) },
		isOwn && !calendar.isDefault && { icon: star, text: text('calendar.make_default'), action: () => makeDefault(sync, calendar) },
		{ icon: userGroup, text: text('generic.share'), action: () => screens.push({ kind: 'sharing', id: calendar.id }) },
		manage && {
			icon: trash,
			text: text('generic.delete'),
			danger: true,
			async action() {
				const question = `${text('calendar.delete_confirm', { name: calendar.name })}\n${text('generic.action_irreversible')}`;
				if (!(await confirmAction(question, text('generic.delete')))) return;
				await deleteCalendar(sync, calendar.id);
				setHidden(calendar.id, false);
			},
		}
	);
}
