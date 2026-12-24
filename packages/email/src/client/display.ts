import { text } from '@axium/client';
import { origin } from '@axium/client/requests';
import type { User } from '@axium/core';
import type { Email } from '../common.js';
import { attachmentURL } from './attachments.js';
import { isOwnAddress } from './compose.js';

/** Who a listed message is shown as being from, or to if the user wrote it */
export function correspondents(user: Pick<User, 'username'>, { folder, to, from, conversation }: Email): string {
	if (folder == 'drafts' || (folder == 'sent' && !conversation?.unread && conversation?.count == 1))
		return to.map(mailbox => mailbox.name || mailbox.address).join(', ') || text('email.no_recipients');
	if (conversation && conversation.senders.length > 1) return conversation.senders.join(', ');
	return isOwnAddress(user, from.address) ? text('email.from_you') : from.name || from.address;
}

/** The time for today, otherwise the day */
export function shortDate(date: Date): string {
	const received = date.toTemporalInstant().toZonedDateTimeISO(Temporal.Now.timeZoneId());
	const day = received.toPlainDate();
	const today = Temporal.Now.plainDateISO();
	if (day.equals(today)) return received.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' });
	if (day.year == today.year) return day.toLocaleString(undefined, { month: 'short', day: 'numeric' });
	return day.toLocaleString();
}

/** Whether sanitized HTML has images that are loaded from other servers */
export function hasRemoteImages(html: string): boolean {
	return /<img[^>]* src="https?:/.test(html);
}

/** The part of sanitized HTML before the message it replies to */
export function beforeQuote(html: string): string {
	return html.split(/<(?:div|blockquote) [^>]*(?:class="(?:axium|gmail|protonmail|yahoo)_quote|type="cite")/, 1)[0];
}

/** Whether sanitized HTML sets its own colors, so it can't be shown in the colors of the app */
export function hasOwnColors(html: string): boolean {
	return / bgcolor="| color="|<style>|style="[^"]*\b(?:color|background(?:-color)?):/.test(html);
}

export interface DisplayOptions {
	showRemoteImages: boolean;
	/** Styles for messages that don't set their own colors */
	theme: { colorScheme: 'light' | 'dark'; text: string; link: string };
	/** The address of an attachment shown in the body */
	resolveAttachment?(this: void, attachment: Email['attachments'][number]): string;
}

/**
 * A complete page that shows the sanitized HTML of a message.
 * It can't run scripts, or load anything other than the images that are allowed.
 */
export function displayDocument(email: Email, options: DisplayOptions): string {
	const { showRemoteImages, theme, resolveAttachment = attachment => attachmentURL(attachment, true) } = options;

	const html = (email.html ?? '').replaceAll(/ src="cid:([^"]*)"/g, (_, contentId: string) => {
		const attachment = email.attachments.find(attachment => attachment.contentId == contentId.replaceAll('&amp;', '&'));
		return attachment ? ` src="${resolveAttachment(attachment)}"` : '';
	});

	const policy = [
		"default-src 'none'",
		"style-src 'unsafe-inline'",
		`img-src data: ${origin}${showRemoteImages ? ' https: http:' : ''}`,
		"form-action 'none'",
		"base-uri 'none'",
	].join('; ');

	const colors = hasOwnColors(email.html ?? '')
		? ':root { color-scheme: light; background-color: #fff; color: #222 } body { padding: 0.75em }'
		: `:root { color-scheme: ${theme.colorScheme}; background-color: transparent; color: ${theme.text} } a { color: ${theme.link} }`;

	return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width">
<style>
${colors}
body { margin: 0; font-family: sans-serif; font-size: 15px; line-height: 1.5; overflow-wrap: break-word }
img { max-width: 100%; height: auto }
pre { white-space: pre-wrap }
blockquote { margin: 0 0 0.75em; padding-left: 1em; border-left: 3px solid #8886 }
</style>
</head>
<body>${html}</body>
</html>`;
}
