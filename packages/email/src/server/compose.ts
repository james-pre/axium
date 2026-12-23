import { toEmailHTML, toEmailText, type RichTextNode } from '@axium/rich-text';
import { database } from '@axium/server/database';
import { error } from '@axium/server/requests';
import { InlineImage, inlineImageType, type EmailInit, type Quote } from '../common.js';
import { sanitizeHTML } from './html.js';

export interface ComposedBody {
	text: string;
	html: string | null;
	/** Content IDs of the attachments that the HTML shows */
	shown: string[];
}

function escapeHTML(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function textToHTML(text: string): string {
	return escapeHTML(text).replaceAll(/\r?\n/g, '<br>');
}

function inlineImage(node: RichTextNode): InlineImage | undefined {
	return InlineImage.safeParse(node.attrs?.data).data;
}

function inlineImageHTML(node: RichTextNode): string {
	const image = inlineImage(node);
	if (!image) return '';
	const width = image.width ? ` width="${image.width}"` : '';
	return `<img src="cid:${escapeHTML(image.contentId)}" alt="${escapeHTML(image.name)}"${width} style="max-width: 100%">`;
}

function inlineImageText(node: RichTextNode): string {
	const image = inlineImage(node);
	return image ? `[${image.name}]` : '';
}

interface QuotedMessage {
	text: string;
	html: string;
	hasFormatting: boolean;
}

async function quoted(userId: string, { emailId, kind, introduction }: Quote): Promise<QuotedMessage> {
	const original = await database
		.selectFrom('emails')
		.select(['text', 'html'])
		.where('id', '=', emailId)
		.where('userId', '=', userId)
		.executeTakeFirst();

	if (!original) error(409, 'The quoted message no longer exists. Remove the quote to continue.');

	const text = original.text ?? '';
	const html = original.html ? sanitizeHTML(original.html) : textToHTML(text);

	if (kind == 'forward')
		return { text: `${introduction}\n\n${text}`, html: `<p>${textToHTML(introduction)}</p>${html}`, hasFormatting: !!original.html };

	// Styles of the quoted message would also apply to the reply above it
	const unstyled = html.replace(/^<style>[\s\S]*?<\/style>/, '');

	return {
		text: `${introduction}\n${text.replaceAll(/^/gm, '> ')}`,
		html: `<div class="axium_quote"><p>${textToHTML(introduction)}</p><blockquote type="cite" style="margin: 0; padding-left: 1em; border-left: 3px solid #ccc">${unstyled}</blockquote></div>`,
		hasFormatting: !!original.html,
	};
}

function shownAttachments(html: string | null): string[] {
	return (html ?? '')
		.matchAll(/ src="cid:([^"]+)"/g)
		.map(([, id]) => id.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
		.toArray();
}

/** The plain text and HTML of a composed message, including any quoted one. */
export async function composeBody(userId: string, init: Pick<EmailInit, 'content' | 'text' | 'quote'>): Promise<ComposedBody> {
	const { content, quote } = init;

	const text = content ? toEmailText(content, { nodes: { [inlineImageType]: inlineImageText } }) : (init.text ?? '');
	const html = content ? toEmailHTML(content, { nodes: { [inlineImageType]: inlineImageHTML } }) : null;

	if (!quote) return { text, html, shown: shownAttachments(html) };

	const original = await quoted(userId, quote);
	const combined = html !== null || original.hasFormatting ? `${html ?? textToHTML(text)}${original.html}` : null;

	return {
		text: `${text}\n\n${original.text}`,
		html: combined,
		shown: shownAttachments(combined),
	};
}

/** The text of a draft, without the message it quotes */
export function draftText(init: Pick<EmailInit, 'content' | 'text'>): string {
	return init.content ? toEmailText(init.content, { nodes: { [inlineImageType]: inlineImageText } }) : (init.text ?? '');
}
