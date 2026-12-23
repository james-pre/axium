import { registerNativeViewElement } from '@nativescript-community/svelte-native/dom';
import { Color, CssProperty, Label, Style, type GestureEventData, type TapGestureEventData } from '@nativescript/core';
import type { Token } from 'marked';

function refreshText(target: Style): void {
	const view = target.viewRef?.get();
	if (view instanceof RichText) view.refresh();
}

function colorStyle(name: 'linkColor' | 'codeColor', cssName: string): CssProperty<Style, Color> {
	const property = new CssProperty<Style, Color>({
		name,
		cssName,
		equalityComparer: (first, second) => Color.equals(first, second),
		valueConverter: value => new Color(value),
		valueChanged: refreshText,
	});
	property.register(Style);
	return property;
}

colorStyle('linkColor', 'link-color');
colorStyle('codeColor', 'code-background-color');

interface Colors {
	link: number;
	code: number;
}

interface LinkRange {
	start: number;
	end: number;
	href: string;
}

const { Typeface } = android.graphics;
const { BackgroundColorSpan, ForegroundColorSpan, StrikethroughSpan, StyleSpan, TypefaceSpan } = android.text.style;
const { SPAN_EXCLUSIVE_EXCLUSIVE } = android.text.Spanned;

function decodeEntities(text: string): string {
	return text.replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, entity =>
		android.text.Html.fromHtml(entity, android.text.Html.FROM_HTML_MODE_LEGACY).toString()
	);
}

/** Builds styled text from inline Markdown. */
class Writer {
	readonly output = new android.text.SpannableStringBuilder();
	readonly links: LinkRange[] = [];

	constructor(protected readonly colors: Colors) {}

	protected style(start: number, ...spans: object[]): void {
		const end = this.output.length();
		if (end == start) return;
		for (const span of spans) this.output.setSpan(span as java.lang.Object, start, end, SPAN_EXCLUSIVE_EXCLUSIVE);
	}

	write(tokens: Token[]): void {
		for (const token of tokens) this.writeToken(token);
	}

	protected writeToken(token: Token): void {
		const start = this.output.length();
		switch (token.type) {
			case 'strong':
				this.write(token.tokens ?? []);
				this.style(start, new StyleSpan(Typeface.BOLD));
				return;
			case 'em':
				this.write(token.tokens ?? []);
				this.style(start, new StyleSpan(Typeface.ITALIC));
				return;
			case 'del':
				this.write(token.tokens ?? []);
				this.style(start, new StrikethroughSpan());
				return;
			case 'codespan':
				// narrow spaces keep the background from touching the text
				this.output.append(`\u202f${token.text}\u202f`);
				this.style(start, new TypefaceSpan('monospace'), new BackgroundColorSpan(this.colors.code));
				return;
			case 'link':
			case 'image':
				if (token.type == 'link' && token.tokens?.length) this.write(token.tokens);
				else this.output.append(decodeEntities(token.text || token.href));
				this.style(start, new ForegroundColorSpan(this.colors.link));
				this.links.push({ start, end: this.output.length(), href: token.href });
				return;
			case 'br':
				this.output.append('\n');
				return;
			case 'html':
				if (/^<br\s*\/?>/i.test(token.raw)) this.output.append('\n');
				return;
			default:
				if ('tokens' in token && token.tokens) this.write(token.tokens);
				else this.output.append(decodeEntities('text' in token ? token.text : token.raw));
		}
	}
}

export interface LinkEventData extends GestureEventData {
	href: string;
}

/** A label for inline Markdown, which notifies `link` when a link in it is tapped */
export class RichText extends Label {
	protected links: LinkRange[] = [];
	private _tokens: Token[] = [];

	constructor() {
		super();
		this.textWrap = true;
		this.on('tap', event => this.openLink(event as TapGestureEventData));
	}

	get tokens(): Token[] {
		return this._tokens;
	}

	set tokens(tokens: Token[]) {
		this._tokens = tokens;
		this.refresh();
	}

	refresh(): void {
		if (this.nativeTextViewProtected) this._setNativeText();
	}

	_setNativeText(): void {
		const style = this.style as Style & { linkColor?: Color; codeColor?: Color };
		const writer = new Writer({ link: style.linkColor?.android ?? 0, code: style.codeColor?.android ?? 0 });
		writer.write(this._tokens);
		this.links = writer.links;
		this.nativeTextViewProtected.setBreakStrategy(android.text.Layout.BREAK_STRATEGY_SIMPLE);
		this.nativeTextViewProtected.setText(writer.output as unknown as string);
	}

	protected openLink(event: TapGestureEventData): void {
		if (!this.links.length) return;
		const { density } = this.nativeTextViewProtected.getResources().getDisplayMetrics();
		const offset = this.nativeTextViewProtected.getOffsetForPosition(event.getX() * density, event.getY() * density);
		const link = this.links.find(({ start, end }) => offset >= start && offset < end);
		if (link) this.notify({ ...event, eventName: 'link', object: this, href: link.href } as LinkEventData);
	}
}

registerNativeViewElement('richText', () => RichText);
