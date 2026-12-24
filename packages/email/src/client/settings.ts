import { text } from '@axium/client';
import { builtinColors, encodeColor } from '@axium/core/color';
import { toPlainText, type RichTextDocument } from '@axium/rich-text';
import { Filter, type Email, type EmailSettings, type Label } from '../common.js';

export const defaultSettings: EmailSettings = { signature: null, trustedSenders: [], labels: [], filters: [] };

/** Whether remote images in a message are shown without asking */
export function isTrusted(email: Email, { trustedSenders }: Pick<EmailSettings, 'trustedSenders'>): boolean {
	return email.verification?.result == 'pass' && trustedSenders.includes(email.from.address.toLowerCase());
}

/** The signature to save, which is nothing when it is blank */
export function toSignature(content: RichTextDocument): RichTextDocument | null {
	return toPlainText(content).trim() ? content : null;
}

export function newLabel(name: string, labels: Label[]): Label {
	return { id: crypto.randomUUID(), name, color: encodeColor(builtinColors[labels.length % builtinColors.length], true) };
}

/** The settings to change to delete a label */
export function withoutLabel({ labels, filters }: EmailSettings, id: string): Pick<EmailSettings, 'labels' | 'filters'> {
	return {
		labels: labels.filter(label => label.id != id),
		filters: filters.map(filter => ({ ...filter, labels: filter.labels.filter(label => label != id) })),
	};
}

export const filterConditions = ['from', 'to', 'subject', 'words'] as const;

export const filterFlags = ['read', 'starred', 'trusted'] as const;

export function newFilter(): Filter {
	return { id: crypto.randomUUID(), labels: [], read: false, starred: false, trusted: false };
}

/** Checks a filter that the user filled in, throwing if it would not do anything. */
export function parseFilter(draft: Filter): Filter {
	const filter = { ...draft };
	for (const condition of filterConditions) filter[condition] = filter[condition]?.trim() || undefined;

	if (filterConditions.every(condition => !filter[condition]) && !filter.hasAttachment)
		throw new Error(text('email.settings.filter_needs_condition'));
	if (!filter.folder && !filter.labels.length && filterFlags.every(flag => !filter[flag]))
		throw new Error(text('email.settings.filter_needs_action'));

	return Filter.parse(filter);
}

/** Filters with one added, or replaced if it is already there */
export function withFilter(filters: Filter[], filter: Filter): Filter[] {
	const exists = filters.some(({ id }) => id == filter.id);
	return exists ? filters.map(other => (other.id == filter.id ? filter : other)) : [...filters, filter];
}

export function describeConditions(filter: Filter): string {
	const conditions = filterConditions.flatMap(condition => {
		const value = filter[condition];
		return value ? `${text(`email.settings.filter_${condition}`)}: ${value}` : [];
	});
	if (filter.hasAttachment) conditions.push(text('email.settings.filter_attachment'));
	return conditions.join(', ');
}

export function describeActions(filter: Filter, labels: Label[]): string {
	const actions = filterFlags.flatMap(flag => (filter[flag] ? text(`email.settings.filter_${flag}`) : []));
	if (filter.folder) actions.unshift(text('email.settings.filter_moved', { folder: text(`email.${filter.folder}`) }));
	for (const label of labels) {
		if (filter.labels.includes(label.id)) actions.push(text('email.settings.filter_label', { name: label.name }));
	}
	return actions.join(', ');
}
