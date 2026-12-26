import type { $API, APIParameters, Endpoint, RequestBody, Result } from '@axium/core/api';
import features from '@axium/core/features';
import type { RequestMethod } from '@axium/core/requests';
import * as io from 'ioium';
import { omit } from 'utilium';
import * as z from 'zod';
import type * as ai from './common.js';

/** Calls an Axium API route as the user, e.g. `fetchAPI` on a client or `callAPI` on the server */
export type APICaller = <const E extends Endpoint, const M extends keyof $API[E] & RequestMethod>(
	method: M,
	endpoint: E,
	data?: RequestBody<M, E>,
	...params: APIParameters<E>
) => Promise<Result<M, E>>;

/** Timers kept by the host the loop runs on, which notifies the user when they end */
export interface Timers {
	start(init: ai.TimerInit): Promise<ai.Timer>;
	list(): Promise<ai.Timer[]>;
	cancel(id: string): Promise<ai.Timer>;
}

export interface CommandResult {
	/** `null` when the command was stopped */
	exitCode: number | null;
	stdout: string;
	stderr: string;
	timedOut: boolean;
}

export interface CommandOptions {
	timeout?: Temporal.DurationLike;
	/** Given to the command as its input */
	stdin?: Uint8Array;
	signal?: AbortSignal;
}

/**
 * A place to run commands and keep files for one conversation, e.g. a virtual machine on the server.
 * Paths are relative to the directory commands start in.
 */
export interface Sandbox {
	/** What commands can reach on the internet */
	readonly network: ai.SandboxNetwork;
	run(command: string, options?: CommandOptions): Promise<CommandResult>;
	read(path: string, signal?: AbortSignal): Promise<Uint8Array>;
	write(path: string, data: Uint8Array | ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<void>;
	/** @param search Only lists files whose paths contain this, ignoring case */
	list(search?: string, signal?: AbortSignal): Promise<ai.SandboxFiles>;
}

export interface Context {
	/** The user the tool acts for */
	userId: string;
	/** The conversation the call is from, when it is saved */
	conversationId?: string;
	api: APICaller;
	/**
	 * Requests a route that `api` can't, such as `/raw/storage/:id` for a file's content.
	 * @throws when the route responds with an error
	 */
	request(this: void, path: string, init?: RequestInit): Promise<Response>;
	/** What local times given to and by the user are in */
	timeZone: string;
	signal: AbortSignal;
	timers: Timers;
	/** Only present when the host offers one */
	sandbox?: Sandbox;
}

/** What the user allowed a call's tool group, by field key */
export type Grant<Key extends string = string> = Record<Key, string>;

export interface CallContext<Key extends string = string> extends Context {
	/** Empty for tools without grant fields */
	grant: Grant<Key>;
}

/** A choice the user makes when allowing a tool group, limiting what its tools may do */
export interface GrantField<Key extends string = string> {
	key: Key;
	label: string;
	/** The user's choices, e.g. their projects. Ordered choices go from narrowest to widest. */
	choices(userId: string): ai.GrantChoice[] | Promise<ai.GrantChoice[]>;
	/** Used when the user hasn't chosen, including when they allow the group in every conversation. Defaults to the first choice. */
	default?: string;
}

/** Tools the user approves together, e.g. all of one plugin's tools */
export interface Group<Key extends string = string> {
	/** Unique among tool and group names, in `snake_case` */
	name: string;
	/** Shown to the user */
	label: string;
	fields?: readonly GrantField<Key>[];
	/** Calling any of the group's tools taints the conversation */
	taints?: boolean;
}

export interface Tool<Input extends z.ZodObject = z.ZodObject, Key extends string = string> {
	/** Unique among tool and group names, in `snake_case` */
	name: string;
	/** Shown to the model; formats belong in the input schema's descriptions */
	description: string;
	environment: ai.Environment;
	access: ai.ToolAccess;
	/**
	 * Whether calls ask first, unless the user changed it.
	 * `ask` applies to read tools too and ignores the user's preference for confirming writes.
	 * Without it, only writes ask.
	 */
	approval?: ai.Approval;
	/** Approved together with the group's other tools, and limited by what the user chose for its fields */
	group?: Group<Key>;
	input: Input;
	/** Whether the tool can be offered, e.g. `false` while its configuration is missing */
	available?(): boolean;
	/** Only offered to models that accept this kind of input */
	needs?: ai.Modality;
	/** Calling the tool taints the conversation, leaving it out of periodic memory updates for good */
	taints?: boolean;
	/**
	 * Results have text that anyone could have written, such as messages the user received.
	 * After calling the tool, outbound tools ask first for the rest of the conversation.
	 */
	untrusted?: boolean;
	/** Whether the tool can send data to places the model chooses, such as any website */
	outbound?(context: Context): boolean;
	/** Only offered when the host offers a sandbox, for tools that use it along with another environment */
	usesSandbox?: boolean;
	/** The result is given to the model as-is when it's a string, and as JSON otherwise */
	run(input: z.infer<Input>, context: CallContext<Key>): Promise<unknown>;
}

const registry = new Map<string, Tool>();
const groups = new Map<string, Group>();

/** @throws if the tool's name is taken, or another group has its group's name */
export function add<const Input extends z.ZodObject, const Key extends string = never>(tool: Tool<Input, Key>): void {
	if (registry.has(tool.name) || groups.has(tool.name)) throw new ReferenceError(`The name "${tool.name}" is already used`);

	const { group } = tool;
	if (group) {
		const existing = groups.get(group.name);
		if (existing && existing !== group) throw new ReferenceError(`Another tool group is named "${group.name}"`);
		if (registry.has(group.name)) throw new ReferenceError(`The name "${group.name}" is already used`);
		groups.set(group.name, group);
	}

	registry.set(tool.name, tool);
}

/** Whether calling the tool taints the conversation */
export function taints(tool: Tool | undefined): boolean {
	return !!(tool?.taints || tool?.group?.taints);
}

/** What approvals and grants are kept by: the tool's group, or the tool itself */
export function approvalKey(tool: Tool): string {
	return tool.group?.name ?? tool.name;
}

async function fieldsFor(group: Group, userId: string): Promise<ai.GrantField[]> {
	return await Promise.all(
		(group.fields ?? []).map(async (field): Promise<ai.GrantField> => {
			const choices = await field.choices(userId);
			return { key: field.key, label: field.label, choices, default: field.default ?? choices[0]?.value ?? '' };
		})
	);
}

/** How the user approves a tool or tool group, by either's name */
export async function approvalInfo(name: string, userId: string): Promise<ai.ApprovalInfo | undefined> {
	const group = groups.get(name) ?? registry.get(name)?.group;
	if (!group) return registry.has(name) ? { key: name, tools: [name], fields: [] } : undefined;

	const members = Array.from(registry.values()).filter(tool => tool.group === group);
	return { key: group.name, label: group.label, tools: members.map(tool => tool.name), fields: await fieldsFor(group, userId) };
}

/** What a call may do: the user's choices where they are still valid, and each field's default otherwise */
export async function resolveGrant(tool: Tool | undefined, userId: string, chosen: ai.Grant = {}): Promise<Grant> {
	const grant: Grant = {};
	if (!tool?.group?.fields?.length) return grant;

	for (const field of await fieldsFor(tool.group, userId)) {
		const value = chosen[field.key];
		grant[field.key] = value !== undefined && field.choices.some(choice => choice.value == value) ? value : field.default;
	}

	return grant;
}

/** The tools allowed by the user's preferences and the instance's features */
export interface AllowedOptions {
	/** Leaves out tools that use the user's data or memories */
	anonymous?: boolean;
	/** Whether the host offers a sandbox */
	sandbox?: boolean;
	/** What the model accepts besides text */
	inputs?: ai.Modality[];
}

export function allowed(preferences: ai.Preferences['tools'], { anonymous, sandbox, inputs }: AllowedOptions = {}): Tool[] {
	return Array.from(registry.values()).filter(tool => {
		if (tool.available && !tool.available()) return false;
		if (tool.needs && !inputs?.includes(tool.needs)) return false;
		if (tool.usesSandbox && !sandbox) return false;

		switch (tool.environment) {
			case null:
				return true;
			case 'web':
				return preferences.web && features('ai-network');
			case 'sandbox':
				return !!sandbox;
			case 'account':
				if (anonymous || !features('ai-account-access')) return false;
				return preferences.account_access == 'write' || (preferences.account_access == 'read' && tool.access == 'read');
			case 'memory':
				return preferences.memory && features('ai-memory') && !anonymous;
		}
	});
}

/**
 * Whether a call must wait for the user's approval.
 * @param allowed Tools and tool groups the user allowed for the rest of the conversation
 * @param risky Whether the call could send away what an untrusted result asked for, so it asks unless the user allowed the tool
 */
export function needsApproval(
	tool: Tool | undefined,
	preferences: ai.Preferences['tools'],
	allowed: ReadonlySet<string>,
	risky: boolean = false
): boolean {
	if (!tool) return false;

	const key = approvalKey(tool);
	if (allowed.has(key)) return false;

	const preference = preferences.approvals[key];
	if (tool.approval == 'ask' || risky) return preference != 'allow';
	if (tool.access != 'write' || !preferences.confirm_writes) return false;
	return (preference ?? tool.approval ?? 'ask') == 'ask';
}

/** A date and time in a time zone, as tools show them to the model */
export function localTime(date: Date, timeZone: string): string {
	return date.toTemporalInstant().toZonedDateTimeISO(timeZone).toPlainDateTime().toString({ smallestUnit: 'minute' });
}

/** Tools in the OpenAI chat completions format */
export function definitions(offered: Tool[]) {
	return offered.map(tool => {
		const schema = z.toJSONSchema(tool.input, {
			override({ jsonSchema }) {
				if (jsonSchema.format == 'uuid') delete jsonSchema.pattern;
			},
		});
		return {
			type: 'function' as const,
			function: { name: tool.name, description: tool.description, parameters: omit(schema, '$schema') },
		};
	});
}

/** Characters of a result given to the model */
const maxResultLength = 32_000;

export interface Image {
	/** A MIME type, e.g. `image/png` */
	type: string;
	data: Uint8Array;
}

/** A tool result that also shows the model images, which only the turn it ran in keeps */
export class WithImages {
	constructor(
		/** What is saved, and what later turns see instead of the images */
		readonly text: string,
		readonly images: Image[]
	) {}
}

/**
 * Thrown by a tool when the call needs more than what the user allowed its group, so the user is asked to allow it.
 * Calls of tools without grant fields fail with it instead, as they do when the user already approved the call.
 */
export class GrantNeeded<Key extends string = string> extends Error {
	readonly name = 'GrantNeeded';

	constructor(
		/** Field values that would let the call run, shown to the user over what they allowed before */
		readonly suggested: Partial<Grant<Key>>,
		message = 'This needs more than the user allowed'
	) {
		super(message);
	}
}

export interface CallResult {
	/** `awaiting` is a call that threw `GrantNeeded` */
	status: 'done' | 'error' | 'awaiting';
	/** What the model sees */
	content: string;
	/** Shown to the model for the rest of the turn, but not saved */
	images?: Image[];
	/** What the user sees */
	error: string | null;
	grantRequest?: ai.GrantRequest;
}

function failure(error: string): CallResult {
	return { status: 'error', content: 'Error: ' + error, error };
}

/** Validates a call's arguments and runs it. Never throws: failures are described for the model. */
export async function run(tool: Tool | undefined, call: ai.ToolCall, context: CallContext): Promise<CallResult> {
	if (!tool) return failure(`The tool "${call.name}" is not available`);

	let input: unknown;
	try {
		input = JSON.parse(call.arguments || '{}');
	} catch {
		return failure('The arguments are not valid JSON');
	}

	const parsed = tool.input.safeParse(input);
	if (!parsed.success) return failure('Invalid arguments:\n' + z.prettifyError(parsed.error));

	try {
		const result = await tool.run(parsed.data, context);
		if (result instanceof WithImages) return { status: 'done', content: result.text, images: result.images, error: null };

		const text = typeof result == 'string' ? result : JSON.stringify(result);
		if (text.length <= maxResultLength) return { status: 'done', content: text, error: null };

		if (typeof result != 'string') return failure(`The result is too large (${text.length} characters); ask for less`);

		return {
			status: 'done',
			content: text.slice(0, maxResultLength) + `\n[Truncated: showing ${maxResultLength} of ${text.length} characters]`,
			error: null,
		};
	} catch (error) {
		if (error instanceof GrantNeeded && tool.group?.fields?.length) {
			const suggested = Object.fromEntries(
				Object.entries(error.suggested).filter((entry): entry is [string, string] => typeof entry[1] == 'string')
			);
			return { status: 'awaiting', content: '', error: null, grantRequest: { suggested, reason: error.message } };
		}
		io.debug('AI: tool', tool.name, 'failed:', io.errorText(error));
		return failure(io.errorText(error));
	}
}

export function get(name: string): Tool | undefined {
	return registry.get(name);
}
