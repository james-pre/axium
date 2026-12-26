import type * as ai from '../common.js';

export const decisions = ['deny', 'once', 'chat', 'always'] as const satisfies ai.Decision[];

/** Characters of a result shown */
const maxShown = 4000;

export interface ToolCallText {
	/** The call's input, formatted for reading */
	input: string;
	/** The first text in the input, e.g. the URL being read */
	preview?: string;
}

function describeValue(value: unknown): string {
	if (typeof value == 'string') return value.includes('\n') ? '\n' + value.replaceAll(/^/gm, '\t') : value;
	if (Array.isArray(value) && value.every(item => typeof item != 'object')) return value.join(', ');
	return JSON.stringify(value);
}

export function describeCall(call: ai.ToolCall): ToolCallText {
	let input: unknown;
	try {
		input = JSON.parse(call.arguments || '{}');
	} catch {
		return { input: call.arguments };
	}

	if (!input || typeof input != 'object') return { input: call.arguments };

	return {
		input: Object.entries(input)
			.map(([key, value]) => `${key}: ${describeValue(value)}`)
			.join('\n'),
		preview: Object.values(input).find(value => typeof value == 'string'),
	};
}

/** A tool's result, formatted for reading and shortened when it is long */
export function describeResult(content: string): string {
	let shown: string;
	try {
		shown = JSON.stringify(JSON.parse(content), null, 2);
	} catch {
		shown = content;
	}
	return shown.length > maxShown ? shown.slice(0, maxShown) + '\n…' : shown;
}
