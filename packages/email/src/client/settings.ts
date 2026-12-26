import { text } from '@axium/client';
import { toPlainText, type RichTextDocument } from '@axium/rich-text';
import * as locales from '@james-pre/locales';
import * as z from 'zod';
import { Filter, type Email, type EmailSettings, type Label } from '../common.js';

export { newLabel } from '../common.js';

export const defaultSettings: EmailSettings = { signature: null, trustedSenders: [], labels: [], filters: [] };

/** Whether remote images in a message are shown without asking */
export function isTrusted(email: Email, { trustedSenders }: Pick<EmailSettings, 'trustedSenders'>): boolean {
	return email.verification?.result == 'pass' && trustedSenders.includes(email.from.address.toLowerCase());
}

/** The signature to save, which is nothing when it is blank */
export function toSignature(content: RichTextDocument): RichTextDocument | null {
	return toPlainText(content).trim() ? content : null;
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

/** The form for a filter, where labels are chosen from the user's */
export function filterForm(labels: Label[]) {
	const actions = Filter.pick({ folder: true, read: true, starred: true, trusted: true });
	const options: Record<string, string> = {};
	for (const { id, name } of labels) options[Object.hasOwn(options, name) ? `${name} (${id})` : name] = id;

	return z.object({
		conditions: Filter.pick({ from: true, to: true, subject: true, words: true, hasAttachment: true }).register(locales.zod, {
			key: 'email.settings.filter_conditions',
		}),
		actions: (labels.length
			? actions.extend({
					labels: z.enum(options).array().register(locales.zod, { key: 'email.settings.filter_labels' }),
				})
			: actions
		).register(locales.zod, { key: 'email.settings.filter_actions' }),
	});
}

/** Checks a filter that the user filled in, throwing if it would not do anything. */
export function parseFilter(draft: Filter): Filter {
	const filter = { ...draft };
	for (const condition of filterConditions) filter[condition] = filter[condition]?.trim() || undefined;
	filter.hasAttachment ||= undefined;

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
