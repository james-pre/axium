import { newAction } from '@axium/mobile/intents';
import { launchIntent } from '@axium/mobile/notifications';
import { defineWidget, listViews, type WidgetRow } from '@axium/mobile/widgets';
import type { Note } from '@axium/notes/common';
import { text } from '@james-pre/locales';
import { noteSync } from './sync';

/** How many notes can be chosen from */
const maxChoices = 50;

const lists = {
	pinned: () => text('notes.pinned'),
	recent: () => text('notes.mobile.widget.recent'),
};

function isList(choice: string): choice is keyof typeof lists {
	return choice in lists;
}

/** Pinned notes, or recent ones if there are none */
function initialChoice(notes: Note[]): keyof typeof lists {
	return notes.some(note => note.pinned) ? 'pinned' : 'recent';
}

function noteRow({ id, title, content }: Note): WidgetRow {
	return {
		key: id,
		title: title || text('notes.title_placeholder'),
		isBold: true,
		detail: content?.trim(),
		detailLines: 2,
		url: '/notes/' + id,
	};
}

/** Each paragraph of a note, so all of it can be scrolled to */
function paragraphs({ id, content }: Note): WidgetRow[] {
	const parts = content?.split(/\n(?:\s*\n)+/).filter(part => part.trim()) ?? [];
	return parts.map((part, i) => ({ key: `${id}:${i}`, title: part.trimEnd(), titleLines: 100, url: '/notes/' + id }));
}

function recentNotes(notes: Note[]): Note[] {
	return notes.toSorted((first, second) => +second.modified - +first.modified);
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	sync: noteSync,
	render(widget) {
		const notes = recentNotes(noteSync(widget.account).get('notes'));
		const add = { label: text('notes.new'), intent: launchIntent('/notes').setAction(newAction) };
		const note = notes.find(note => note.id == widget.choice);

		if (note)
			return listViews(widget, {
				title: note.title || text('notes.title_placeholder'),
				url: '/notes/' + note.id,
				rows: paragraphs(note),
				empty: text('notes.mobile.widget.empty_note'),
			});

		const list = widget.choice && isList(widget.choice) ? widget.choice : initialChoice(notes);
		return listViews(widget, {
			title: lists[list](),
			url: '/notes',
			add,
			rows: (list == 'pinned' ? notes.filter(note => note.pinned) : notes).map(noteRow),
			empty: text(list == 'pinned' && notes.length ? 'notes.mobile.widget.no_pinned' : 'notes.no_notes'),
		});
	},
	choices(account) {
		const notes = recentNotes(noteSync(account).get('notes'));
		return {
			title: text('notes.mobile.widget.choose'),
			choices: [
				...Object.entries(lists).map(([id, name]) => ({ id, name: name() })),
				...notes.slice(0, maxChoices).map(({ id, title }) => ({ id, name: title || text('notes.title_placeholder') })),
			],
			initial: initialChoice(notes),
		};
	},
});
