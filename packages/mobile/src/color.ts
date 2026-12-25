import { decodeColor } from '@axium/core/color';
import themes from '@axium/client/themes' with { type: 'json' };
import { Application } from '@nativescript/core';
import { theme } from './account';

/** Colors as the web shows them, whose variables NativeScript doesn't fill in on single views */
function filledIn(color: string): string {
	const style = Application.getRootView()?.style;
	const variables: Record<string, string> = themes[theme as keyof typeof themes] ?? {};
	return color.replaceAll(
		/var\((--[\w-]+), ([\d.]+)\)/g,
		(_, name: string, fallback: string) => style?.getCssVariable(name) ?? variables[name.slice(2)] ?? fallback + '%'
	);
}

/** An encoded color as a CSS color, following the theme when it is adaptive */
export function backgroundColor(encoded: string): string {
	const color = decodeColor(encoded);
	const adaptive = /^hsl\((\S+) (\S+) calc\((.+)\)\)$/.exec(filledIn(color));
	if (!adaptive) return color;
	const [, hue, saturation, lightness] = adaptive;
	const total = lightness.split(' + ').reduce((sum, part) => sum + parseFloat(part), 0);
	return `hsl(${hue}, ${saturation}%, ${total}%)`;
}

/** Whether text on a color needs to be dark or light to be readable, or follows the theme for adaptive colors */
export function textColor(encoded: string): string {
	if (decodeColor(encoded).startsWith('hsl')) return 'var(--fg-normal)';
	const [red, green, blue] = [2, 4, 6].map(start => parseInt(encoded.slice(start, start + 2), 16));
	return red * 0.299 + green * 0.587 + blue * 0.114 > 150 ? '#111111' : '#eeeeee';
}
