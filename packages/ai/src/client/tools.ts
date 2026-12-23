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

export function describeCall(call: ai.ToolCall): ToolCallText {
	let input: unknown;
	try {
		input = JSON.parse(call.arguments || '{}');
	} catch {
		return { input: call.arguments };
	}
	if (typeof input == 'string') return { input };

	const preview = input && typeof input == 'object' ? Object.values(input).find(value => typeof value == 'string') : undefined;
	return { input: JSON.stringify(input, null, 2), preview };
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
