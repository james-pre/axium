import { $API, serverConfigs } from '@axium/core';
import { appPreferences } from '@axium/core/apps';
import type { PushNotification } from '@axium/core/notifications';
import { addServerToClient, type ParseFunctions } from '@axium/core/socket';
import { UploadInit } from '@axium/core/uploads';
import * as locales from '@james-pre/locales';
import { text } from '@james-pre/locales';
import * as zt from '@james-pre/zod-temporal';
import * as z from 'zod';
import * as memory from './memory.js';

export const ModelId = z
	.string()
	.max(64)
	.regex(
		/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/,
		'Model IDs may only contain lowercase letters, numbers, and single dots or dashes between them'
	);

/** Turns a display name into a model ID */
export function modelIdFrom(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, separator => (separator == '.' ? '.' : '-'))
		.replace(/^[.-]+|[.-]+$/g, '')
		.slice(0, 64)
		.replace(/[.-]+$/, '');
}

/** A display name for a model from its repository, e.g. "Gemma 4 E4B" from "org/Gemma-4-E4B-GGUF" */
export function nameFromRepo(repo: string): string {
	return repo
		.split('/')
		.at(-1)!
		.replace(/([-_.](i1|imatrix|gguf))+$/gi, '')
		.replace(/[-_]+/g, ' ');
}

/** A Hugging Face repository */
export const HubRepoId = z
	.string()
	.max(200)
	.regex(/^[\w.-]+\/[\w.-]+$/, 'Repositories have the form <owner>/<name>');

/** A quantization tag, as llama.cpp matches it against file names */
export const QuantTag = z
	.string()
	.max(32)
	.regex(/^[A-Z0-9_]+$/);

export const LlamaConfig = z.object({
	/** The `llama-server` executable, either a path or a name looked up in `PATH` */
	command: z.string().min(1),
	host: z.string().min(1),
	port: z.int().min(1).max(65535),
	/** How many models may be loaded at once, 0 for no limit */
	models_max: z.int().nonnegative(),
	/** Device memory to keep free when loading models, in MiB */
	memory_margin: z.int().nonnegative(),
	/** Options applied to every model, using llama-server's argument names without dashes */
	defaults: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
	/** Used for Hugging Face downloads */
	hf_token: z.string().optional().register(locales.zod, { secret: true }),
});
export interface LlamaConfig extends z.infer<typeof LlamaConfig> {}

export const SandboxConfig = z.object({
	/** Whether every conversation gets an isolated virtual machine to run commands in */
	enabled: z.boolean(),
	/** The container image the root filesystem is built from */
	image: z.string().min(1),
	/** Run as root while building the root filesystem, with access to package registries */
	setup: z.string().register(locales.zod, { multiline: true }),
	/** Memory for each sandbox while it runs a command, in MiB */
	memory: z.int().min(128).max(65_536),
	/** Processors for each sandbox while it runs a command */
	cpus: z.int().min(1).max(64),
	/** Space for each sandbox's files, in MiB */
	disk: z.int().min(64).max(1_048_576),
	/** The longest a command may run */
	timeout: zt.duration().gt({ seconds: 0 }).max({ hours: 1 }),
	/** The most sandboxes running commands at once */
	concurrency: z.int().min(1).max(64),
	/** The largest piece of an attachment sent in one request, in MiB */
	max_transfer_size: z.int().positive(),
});
export interface SandboxConfig extends z.infer<typeof SandboxConfig> {}

export const SearchFallback = z.literal(['none', 'duckduckgo']);
export type SearchFallback = z.infer<typeof SearchFallback>;

export const Config = z
	.object({
		/** Where downloaded models and llama-server's state are kept */
		data_dir: z.string().min(1),
		llama: LlamaConfig,
		/** Used for models without their own system prompt */
		system_prompt: z.string().register(locales.zod, { multiline: true }),
		/** How long a single response may take before it is stopped */
		timeout: zt.duration().gt({ seconds: 0 }),
		/** The most responses the model may give in one turn while using tools */
		max_steps: z.int().positive(),
		/** A SearXNG instance for the web search tool */
		search_url: z.url().nullish(),
		/** A search engine the web search tool uses while `search_url` is unset, which the server sends queries to */
		search_fallback: SearchFallback.register(locales.zod, { prefix: 'ai.search_fallback' }),
		/** The most memories each user may have */
		max_memories: z.int().positive(),
		/** The most characters in a memory's content */
		max_memory_length: z.int().positive().max(10_000),
		/** A recording of the voice that spoken replies imitate, for models that clone voices */
		speaker_reference: z.string().nullish(),
		/** What is said in `speaker_reference`; models that support it then also imitate its accent and delivery */
		speaker_reference_text: z.string().trim().min(1).nullish().register(locales.zod, { multiline: true }),
		sandbox: SandboxConfig,
		/** How much of a request's context is kept free for summarizing the conversation, in percent; conversations are compacted once less is free */
		compact_reserve: z.number().min(1).max(50),
	})
	.register(locales.zod, { prefix: 'ai.config' });
export interface Config extends z.infer<typeof Config> {}

declare module '@axium/core/plugins' {
	export interface $PluginConfigs {
		'@axium/ai': Config;
	}
}

serverConfigs.set('@axium/ai', Config);

/** `default` uses the model's default, `none` disables reasoning, anything else is a level */
export const Reasoning = z
	.string()
	.regex(/^[a-z]+$/)
	.max(16);

/** Reasoning levels with names, lowest to highest */
export const reasoningLevels = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

export const ModelStatus = z.literal(['unavailable', 'downloading', 'incomplete', 'unloaded', 'loading', 'loaded', 'sleeping']);
export type ModelStatus = z.infer<typeof ModelStatus>;

/** Sizes in bytes */
export const MemoryUse = z.object({
	device: z.number().nonnegative(),
	host: z.number().nonnegative(),
});
export interface MemoryUse extends z.infer<typeof MemoryUse> {}

export const ModelMemory = z.object({
	/** At the smallest context the model may be loaded with */
	minimum: MemoryUse.optional(),
	/** While loaded */
	current: MemoryUse.optional(),
	/** The context size while loaded, in tokens */
	context: z.int().optional(),
});
export interface ModelMemory extends z.infer<typeof ModelMemory> {}

/** How llama-server loads a model */
export const ModelOptions = z
	.object({
		/** Comma-separated llama.cpp device names */
		device: z
			.string()
			.max(64)
			.regex(/^[\w,]+$/)
			.optional()
			.register(locales.zod, { placeholder: 'ai.option.automatic' }),
		/** Context size in tokens */
		context: z.int().positive().optional().register(locales.zod, { placeholder: 'ai.option.automatic' }),
		/** Device memory to leave free when fitting the model, in MiB */
		reserve: z.int().nonnegative().optional().register(locales.zod, { placeholder: 'ai.option.automatic' }),
		/** Number of requests the model serves at once */
		parallel: z.int().positive().max(64).optional().register(locales.zod, { placeholder: 'ai.option.automatic' }),
		/** Tokens the model's multi-token prediction (MTP) head drafts per step, from the repository's `mtp-` file; unset turns drafting off */
		draft: z.int().positive().max(16).optional().register(locales.zod, { placeholder: 'ai.option.off' }),
		/** Path of a local multimodal projector file, used instead of the repository's */
		mmproj: z
			.string()
			.regex(/^\/[^\r\n]*$/, 'Must be an absolute path')
			.max(4096)
			.optional()
			.register(locales.zod, { placeholder: 'ai.option.mmproj_default' }),
	})
	.register(locales.zod, { prefix: 'ai.option' });
export interface ModelOptions extends z.infer<typeof ModelOptions> {}

export const DownloadProgress = z.object({
	/** Bytes */
	done: z.number().nonnegative(),
	/** Bytes */
	total: z.number().nonnegative(),
});
export interface DownloadProgress extends z.infer<typeof DownloadProgress> {}

export const Modality = z.literal(['text', 'image', 'audio', 'video']);
export type Modality = z.infer<typeof Modality>;

export const ModelInfo = z.object({
	id: ModelId,
	name: z.string().min(1).max(100),
	/** `<repository>:<quantization>` */
	source: z.string(),
	/** Bytes on disk once downloaded */
	size: z.coerce.bigint().nonnegative(),
	created: z.coerce.date(),
	/** Reasoning levels the model distinguishes, lowest to highest. Empty when it only has on and off; missing when not known yet. */
	reasoningLevels: Reasoning.array().nullish(),
	/** What the chat template does without a reasoning level: `none` or one of the levels. Missing when not known. */
	templateReasoning: Reasoning.nullish(),
	/** Whether the chat template supports tool calls. Missing when not known. */
	tools: z.boolean().nullish(),
	/** What `default` amounts to, set by an administrator */
	reasoning: Reasoning.nullable(),
	systemPrompt: z.string().max(20_000).nullable(),
	options: ModelOptions,
});
export interface ModelInfo extends z.infer<typeof ModelInfo> {}

export const Model = z.object({
	...ModelInfo.shape,
	status: ModelStatus,
	/** The last attempt to load the model failed */
	failed: z.boolean().optional(),
	progress: DownloadProgress.optional(),
	/** The context size the model was trained with, in tokens */
	contextLength: z.int().optional(),
	/** The most tokens one request can hold while loaded, which is less than `memory.context` when the model serves several at once */
	requestContext: z.int().optional(),
	inputs: Modality.array().optional(),
	outputs: Modality.array().optional(),
	memory: ModelMemory.optional(),
});
export interface Model extends z.infer<typeof Model> {}

/** Whether a model can be chatted with */
export function isUsable(model: Pick<Model, 'status'>): boolean {
	return model.status != 'unavailable' && model.status != 'downloading' && model.status != 'incomplete';
}

/** What `default` amounts to for a model, when known */
export function defaultReasoning(model: Pick<Model, 'reasoning' | 'templateReasoning'>): string | null | undefined {
	return model.reasoning ?? model.templateReasoning;
}

export const Device = z.object({
	name: z.string(),
	/** Bytes */
	total: z.number().nonnegative(),
	/** Bytes in use by anything, when known */
	used: z.number().nonnegative().optional(),
});
export interface Device extends z.infer<typeof Device> {}

/** RAM and VRAM */
export const DRAM = z.object({
	devices: Device.array(),
	host: Device,
});
export interface DRAM extends z.infer<typeof DRAM> {}

/** What a model is used for */
export const roles = ['chat', 'assistant', 'coding', 'stt', 'tts'] as const;

export const Role = z.literal(roles);
export type Role = z.infer<typeof Role>;

/** Models for each role, most preferred first */
export const Roles = z.record(Role, ModelId.array().max(50));
export interface Roles extends z.infer<typeof Roles> {}

export const RolesUpdate = z.partialRecord(Role, ModelId.array().max(50));
export interface RolesUpdate extends z.infer<typeof RolesUpdate> {}

/** Roles that use another role's models when none of their own are usable */
const roleFallbacks: Partial<Record<Role, Role>> = { assistant: 'chat', coding: 'chat' };

/** Whether a model has the modalities a role needs */
export function canServe(model: Pick<Model, 'inputs' | 'outputs'>, role: Role): boolean {
	switch (role) {
		case 'stt':
			return !!model.inputs?.includes('audio');
		case 'tts':
			return !!model.outputs?.includes('audio');
		default:
			return !model.outputs || model.outputs.includes('text');
	}
}

function servable(model: Model | undefined, role: Role): model is Model {
	return !!model && isUsable(model) && canServe(model, role);
}

/** The first model of `ids` that is usable, can serve the role and didn't fail to load */
export function firstServable(models: Model[], ids: string[], role: Role): Model | undefined {
	for (const id of ids) {
		const model = models.find(model => model.id == id);
		if (servable(model, role) && !model.failed) return model;
	}
}

/**
 * The model that serves a role: the first usable one in its list that didn't fail to load,
 * then the fallback role's, then any model that can serve it.
 */
export function resolveRole(models: Model[], roleModels: Roles, role: Role): Model | undefined {
	const listed = firstServable(models, roleModels[role], role);
	if (listed) return listed;

	const fallback = roleFallbacks[role];
	if (fallback) return resolveRole(models, roleModels, fallback);
	return models.find(model => servable(model, role) && !model.failed) ?? models.find(model => servable(model, role));
}

export const Models = z.object({
	models: Model.array(),
	roles: Roles,
	memory: DRAM,
	/** Whether llama-server is reachable */
	running: z.boolean(),
});
export interface Models extends z.infer<typeof Models> {}

export const ModelInit = z.object({
	id: ModelId,
	name: Model.shape.name,
	repo: HubRepoId,
	quant: QuantTag,
	options: ModelOptions.optional(),
});
export interface ModelInit extends z.infer<typeof ModelInit> {}

export const ModelUpdate = z.object({
	name: Model.shape.name.optional(),
	reasoning: Reasoning.nullable().optional(),
	systemPrompt: Model.shape.systemPrompt.optional(),
	options: ModelOptions.optional(),
});
export interface ModelUpdate extends z.infer<typeof ModelUpdate> {}

/** `pause` and `resume` apply to downloads */
export const ModelAction = z.object({
	action: z.literal(['load', 'unload', 'pause', 'resume']),
});
export interface ModelAction extends z.infer<typeof ModelAction> {}

export const HubSearch = z.object({
	search: z.string().trim().min(1).max(200),
});

export const HubRepo = z.object({
	id: HubRepoId,
	downloads: z.int().nonnegative(),
	likes: z.int().nonnegative(),
	modified: zt.instant().optional(),
});
export interface HubRepo extends z.infer<typeof HubRepo> {}

/** Where a model's weights would go: all on a device, partly in host memory, or nowhere */
export const Fit = z.literal(['device', 'host', 'none']);
export type Fit = z.infer<typeof Fit>;

export const HubQuant = z.object({
	tag: QuantTag,
	files: z.string().array(),
	/** Bytes, including sidecar files */
	size: z.coerce.bigint().nonnegative(),
	fit: Fit,
});
export interface HubQuant extends z.infer<typeof HubQuant> {}

export const HubDetails = z.object({
	repo: HubRepoId,
	/** The repository the weights were converted from */
	base: HubRepoId.optional(),
	quants: HubQuant.array(),
});
export interface HubDetails extends z.infer<typeof HubDetails> {}

/** What the user allowed a tool group, as the chosen value of each of its fields */
export const Grant = z.record(z.string(), z.string().max(200));
export type Grant = z.infer<typeof Grant>;

/** What a call needs its tool group allowed, when that is more than the user allowed */
export const GrantRequest = z.object({
	/** Field values that would let the call run */
	suggested: Grant,
	/** Why the call needs them */
	reason: z.string().max(1000).optional(),
});
export interface GrantRequest extends z.infer<typeof GrantRequest> {}

/** Grants the user chose for the rest of a conversation, by tool group */
export const Grants = z.record(z.string(), Grant);
export type Grants = z.infer<typeof Grants>;

export const ConversationInit = z.object({
	title: z.string().max(200).optional(),
	/** `null` uses the default model */
	model: ModelId.nullish(),
	reasoning: Reasoning.optional(),
	/** Tools and tool groups the user allowed for the rest of the conversation */
	allowedTools: z.string().array().max(100).optional(),
	grants: Grants.optional(),
	/** Leaves the conversation out of periodic memory updates; this can't be undone */
	tainted: z.literal(true).optional(),
});
export type ConversationInit = z.infer<typeof ConversationInit>;

export const Conversation = z.object({
	id: z.uuid(),
	userId: z.uuid(),
	title: z.string(),
	/** `null` when the model was removed or the default model is used */
	model: ModelId.nullable(),
	reasoning: Reasoning,
	created: z.coerce.date(),
	modified: z.coerce.date(),
	/** Tools and tool groups the user allowed for the rest of the conversation */
	allowedTools: z.string().array(),
	grants: Grants,
	/** Left out of periodic memory updates, permanently */
	tainted: z.boolean(),
});
export interface Conversation extends z.infer<typeof Conversation> {}

/** A `summary` replaces the messages before it for the model */
export const MessageRole = z.literal(['user', 'assistant', 'tool', 'system', 'summary']);
export type MessageRole = z.infer<typeof MessageRole>;

/** Roles of messages people send. The model only responds to `user` messages; it sees `system` ones with the next. */
export const SentRole = z.literal(['user', 'system']);
export type SentRole = z.infer<typeof SentRole>;

/** `awaiting` is a tool call waiting for the user to approve it */
export const MessageStatus = z.literal(['pending', 'done', 'error', 'cancelled', 'awaiting']);
export type MessageStatus = z.infer<typeof MessageStatus>;

/** Where a tool acts  */
export const Environment = z.literal(['account', 'web', 'memory', 'sandbox']).nullable();
export type Environment = z.infer<typeof Environment>;

/** `write` tools change data, so they may need the user's approval */
export const ToolAccess = z.literal(['read', 'write']);
export type ToolAccess = z.infer<typeof ToolAccess>;

/** Whether a tool runs without asking */
export const Approval = z.literal(['ask', 'allow']).register(locales.zod, { prefix: 'ai.approval' });
export type Approval = z.infer<typeof Approval>;

/** `chat` allows the tool for the rest of the conversation, `always` for every conversation */
export const Decision = z.literal(['deny', 'once', 'chat', 'always']);
export type Decision = z.infer<typeof Decision>;

/** A decision, with what it allows when the tool's group has fields */
export const DecisionInit = z.union([Decision, z.object({ decision: Decision, grant: Grant.optional() })]);
export type DecisionInit = z.infer<typeof DecisionInit>;

/** Tool call IDs mapped to the user's choice */
export const Decisions = z.record(z.string(), DecisionInit);
export type Decisions = z.infer<typeof Decisions>;

export const GrantChoice = z.object({ value: z.string(), label: z.string() });
export interface GrantChoice extends z.infer<typeof GrantChoice> {}

export const GrantField = z.object({
	key: z.string(),
	label: z.string(),
	/** Ordered ones go from narrowest to widest */
	choices: GrantChoice.array(),
	/** Used when the user hasn't chosen */
	default: z.string(),
});
export interface GrantField extends z.infer<typeof GrantField> {}

/** How the user approves a tool, or the group of tools it belongs to */
export const ApprovalInfo = z.object({
	/** The group's name, or the tool's when it has no group */
	key: z.string(),
	/** The group's label; tools without a group are named by their locale text */
	label: z.string().optional(),
	/** Names of the tools approved together */
	tools: z.string().array(),
	fields: GrantField.array(),
});
export interface ApprovalInfo extends z.infer<typeof ApprovalInfo> {}

export const ToolCall = z.object({
	id: z.string(),
	name: z.string(),
	/** JSON, as produced by the model */
	arguments: z.string(),
});
export interface ToolCall extends z.infer<typeof ToolCall> {}

export const Usage = z.object({
	promptTokens: z.int().nonnegative(),
	completionTokens: z.int().nonnegative(),
	/** Tokens per second */
	promptSpeed: z.number().optional(),
	/** Tokens per second */
	generationSpeed: z.number().optional(),
});
export interface Usage extends z.infer<typeof Usage> {}

/** How a summary changed the size of the conversation's requests, in tokens */
export const Compaction = z.object({
	/** Whether the summary was made because the context was nearly full, rather than because the user asked */
	automatic: z.boolean(),
	/** What the user asked the summary to focus on */
	instructions: z.string().max(2000).optional(),
	before: z.int().nonnegative().optional(),
	after: z.int().nonnegative().optional(),
});
export interface Compaction extends z.infer<typeof Compaction> {}

/** A file the user added to a conversation's sandbox */
export const Attachment = z.object({
	name: z.string().min(1).max(255),
	/** Relative to the sandbox's files */
	path: z.string().min(1).max(1024),
	/** In bytes */
	size: z.int().nonnegative(),
});
export interface Attachment extends z.infer<typeof Attachment> {}

export const Message = z.object({
	id: z.uuid(),
	conversationId: z.uuid(),
	created: z.coerce.date(),
	role: MessageRole,
	content: z.string(),
	reasoning: z.string().nullable(),
	toolCalls: ToolCall.array().nullable(),
	toolCallId: z.string().nullable(),
	status: MessageStatus,
	error: z.string().nullable(),
	usage: Usage.nullable(),
	voice: z.boolean(),
	attachments: Attachment.array().nullable(),
	compaction: Compaction.nullable(),
	/** For tool calls that await approval because they need more than the user allowed */
	grantRequest: GrantRequest.nullable(),
});
export interface Message extends z.infer<typeof Message> {}

export const MessageInit = z.object({
	/** Sending a message with the same ID again does nothing */
	id: z.uuid().optional(),
	content: z.string().trim().min(1).max(100_000),
	voice: z.boolean().optional(),
	attachments: Attachment.array().max(100).optional(),
	role: SentRole.default('user'),
});
export type MessageInit = z.infer<typeof MessageInit>;

export const CompactInit = z.object({
	/** What the summary should focus on */
	instructions: z.string().trim().max(2000).optional(),
});
export interface CompactInit extends z.infer<typeof CompactInit> {}

export const ConversationAction = z.discriminatedUnion('action', [
	/** Cancel the current response */
	z.object({ action: z.literal('cancel') }),
	/** Retry the last response */
	z.object({ action: z.literal('retry') }),
	/** Replaces the content of one of the user's messages, removes the messages after it, and responds again. */
	MessageInit.pick({ content: true }).extend({ action: z.literal('edit'), message: z.uuid() }),
	/** Approves or denies every tool call awaiting the user, then continues the response */
	z.object({ action: z.literal('decide'), decisions: Decisions }),
	/** Summarizes the conversation, so the model only sees the summary and what comes after it */
	CompactInit.extend({ action: z.literal('compact') }),
]);
export type ConversationAction = z.infer<typeof ConversationAction>;

/** A message in a temporary conversation, which only the client keeps */
export const TemporaryMessage = Message.pick({ id: true, role: true, toolCalls: true, toolCallId: true, status: true }).extend({
	/** Kept so the context view can show the last request's size without the model */
	usage: Usage.nullish(),
	content: z.string().max(100_000),
	voice: z.boolean().default(false),
	attachments: Attachment.array().max(100).nullish(),
	compaction: Compaction.nullish(),
	grantRequest: GrantRequest.nullish(),
	created: z.coerce.date(),
});
export interface TemporaryMessage extends z.infer<typeof TemporaryMessage> {}

export const TemporaryInit = z.object({
	/** `null` uses the default model */
	model: ModelId.nullish(),
	reasoning: Reasoning,
	/** Leaves out the user's memories and tools that use their data */
	anonymous: z.boolean().default(false),
	/** The conversation so far, ending with the message to respond to or the tool calls being decided */
	messages: TemporaryMessage.array().min(1).max(1000),
	/** For the tool calls at the end of `messages` that await the user */
	decisions: Decisions.optional(),
	/** Tools and tool groups the user allowed for the rest of the conversation */
	allowedTools: z.string().array().max(100).default([]),
	grants: Grants.default({}),
	/** Summarizes the conversation instead of responding */
	compact: CompactInit.optional(),
});
export interface TemporaryInit extends z.infer<typeof TemporaryInit> {}

export const TimerLabel = z.string().trim().min(1).max(100);

export const TimerMessage = z.string().trim().min(1).max(200);

/** The longest timer */
export const maxTimerDuration = Temporal.Duration.from({ days: 7 });

export const Timer = z.object({
	id: z.uuid(),
	label: TimerLabel.nullable(),
	/** Shown when the timer ends */
	message: TimerMessage.nullable(),
	duration: zt.duration(),
	created: z.coerce.date(),
	ends: z.coerce.date(),
});
export interface Timer extends z.infer<typeof Timer> {}

/** Groups the notifications of timers */
export const timerTag = 'ai.timer:';

/** The notification for a timer that ended */
export function timerNotification({ id, label, message, ends }: Pick<Timer, 'id' | 'label' | 'message' | 'ends'>): PushNotification {
	return {
		title: label ?? text('ai.timer.title'),
		body: message ?? text('ai.timer.done'),
		url: '/ai',
		tag: timerTag + id,
		timestamp: ends.getTime(),
	};
}

const TimerDetails = z.object({
	label: TimerLabel.optional(),
	message: TimerMessage.optional(),
});

/** A timer that runs for a length of time, or one that ends at a time */
export const TimerInit = z.union([
	TimerDetails.extend({
		duration: zt.duration().gt({ seconds: 0 }).max(maxTimerDuration),
	}),
	TimerDetails.extend({
		at: zt.instant(),
	}),
]);
export type TimerInit = z.infer<typeof TimerInit>;

export const TimerRemoved = z.object({
	id: z.uuid(),
	/** Whether the timer finished, rather than being cancelled */
	done: z.boolean(),
});
export interface TimerRemoved extends z.infer<typeof TimerRemoved> {}

/** `packages` allows only package registries, `public` any public address, and `all` private addresses too */
export const SandboxNetwork = z.literal(['none', 'packages', 'public', 'all']);
export type SandboxNetwork = z.infer<typeof SandboxNetwork>;

export const Preferences = z
	.object({
		/** Used for new conversations instead of the default model */
		model: ModelId.optional(),
		reasoning: z
			.literal(['default', 'none', 'low', 'medium', 'high', 'max'])
			.default('default')
			.register(locales.zod, { prefix: 'ai.reasoning_level' }),
		ctrl_enter: z.boolean().default(false),
		/** Whether conversations are summarized once their context is nearly full */
		auto_compact: z.boolean().default(true),
		/** Added to the system prompt of every conversation */
		instructions: z.string().max(10_000).optional().register(locales.zod, { multiline: true }),
		tools: z
			.object({
				/** What tools may do with the user's Axium data */
				account_access: z
					.literal(['none', 'read', 'write'])
					.default('none')
					.register(locales.zod, { prefix: 'ai.data_access', feature: 'ai-account-access' }),
				/** Whether tools that change the user's data wait for approval */
				confirm_writes: z
					.boolean()
					.default(true)
					.register(locales.zod, { feature: 'ai-account-access', requires: { account_access: ['write'] } }),
				/** Whether tools may search and read the web */
				web: z.boolean().default(false).register(locales.zod, { feature: 'ai-network' }),
				/** What the sandbox can reach on the internet */
				sandbox_network: SandboxNetwork.default('none').register(locales.zod, {
					prefix: 'ai.sandbox_network',
					feature: 'ai-network',
				}),
				/** Overrides of whether calls ask first, by tool or tool group name */
				approvals: z
					.record(z.string(), Approval)
					.default({})
					.register(locales.zod, { feature: 'ai-account-access', requires: { account_access: ['write'] } }),
				/** Whether the assistant uses and saves memories */
				memory: z.boolean().default(true).register(locales.zod, { feature: 'ai-memory' }),
				/** How often the assistant reviews conversations to update its memories */
				memory_updates: memory.UpdateFrequency.default('off').register(locales.zod, {
					prefix: 'ai.memory_updates.frequency',
					feature: 'ai-memory-updates',
					requires: { memory: [true] },
				}),
			})
			.default({
				account_access: 'none',
				confirm_writes: true,
				web: false,
				sandbox_network: 'none',
				approvals: {},
				memory: true,
				memory_updates: 'off',
			}),
	})
	.register(locales.zod, { prefix: 'ai.preferences' });
export interface Preferences extends z.infer<typeof Preferences> {}

appPreferences.set('ai', Preferences);

import type {} from '@axium/core/apps';
declare module '@axium/core/apps' {
	interface $AppPreferences {
		ai: typeof Preferences;
	}
}

/** The closest reasoning setting a model supports to a general preference */
export function preferredReasoning(preference: string, model?: Pick<Model, 'reasoningLevels' | 'reasoning' | 'templateReasoning'>): string {
	if (preference == 'default' || preference == 'none' || !model?.reasoningLevels) return preference;

	const levels = model.reasoningLevels;
	if (!levels.length) return defaultReasoning(model) == 'none' ? 'high' : 'default';
	if (levels.includes(preference)) return preference;

	const ranks = reasoningLevels as readonly string[];
	const target = ranks.indexOf(preference);
	const known = levels.filter(level => ranks.includes(level));
	if (target == -1 || !known.length) return 'default';

	return known.reduce((best, level) => (Math.abs(ranks.indexOf(level) - target) < Math.abs(ranks.indexOf(best) - target) ? level : best));
}

/** Text to speak; long text is spoken in parts by the client */
export const SpeechInit = z.object({
	text: z.string().trim().min(1).max(1000),
});
export interface SpeechInit extends z.infer<typeof SpeechInit> {}

export const Transcription = z.object({
	text: z.string(),
});
export interface Transcription extends z.infer<typeof Transcription> {}

/** What takes up a conversation's context. `other` is the chat template's own formatting. */
export const contextParts = ['system', 'tools', 'user', 'assistant', 'tool_calls', 'tool_results', 'other'] as const;
export const ContextPart = z.literal(contextParts);
export type ContextPart = z.infer<typeof ContextPart>;

export const ContextUsage = z.object({
	model: ModelId,
	/** The most tokens one request can hold, known while the model is loaded */
	limit: z.int().positive().optional(),
	/** Tokens in the conversation's next request */
	used: z.int().nonnegative().optional(),
	/** Whether `used` was counted by the model, rather than taken from the last response */
	counted: z.boolean(),
	/** Tokens by part, when asked for and the model is loaded */
	parts: z.partialRecord(ContextPart, z.int().nonnegative()).optional(),
	/** The system prompt the next request starts with, when asked for */
	prompt: z.string().optional(),
	/** Tokens kept free for summarizing the conversation, when it is compacted automatically and the limit is known */
	reserve: z.int().nonnegative().optional(),
});
export interface ContextUsage extends z.infer<typeof ContextUsage> {}

export const ContextQuery = z.object({
	/** Also counts what each part takes up */
	parts: z.boolean().optional(),
	/** Also returns the system prompt; only for administrators */
	prompt: z.boolean().optional(),
});
export interface ContextQuery extends z.infer<typeof ContextQuery> {}

export const TemporaryContext = TemporaryInit.pick({ model: true, reasoning: true, anonymous: true, messages: true }).extend(
	ContextQuery.shape
);
export interface TemporaryContext extends z.infer<typeof TemporaryContext> {}

export const SandboxFile = z.object({
	/** Relative to the sandbox's files */
	path: z.string(),
	/** In bytes */
	size: z.int().nonnegative(),
	modified: zt.instant(),
});
export interface SandboxFile extends z.infer<typeof SandboxFile> {}

export const SandboxQuery = z.object({
	/** Only lists files whose paths contain this, ignoring case */
	search: z.string().max(200).optional(),
});
export interface SandboxQuery extends z.infer<typeof SandboxQuery> {}

export const SandboxFiles = z.object({
	files: SandboxFile.array(),
	/** Whether there were more files than listed */
	truncated: z.boolean(),
});
export interface SandboxFiles extends z.infer<typeof SandboxFiles> {}

export const TemporaryAction = z.discriminatedUnion('action', [
	/** Cancel the current response */
	z.object({ action: z.literal('cancel') }),
	/** The user is done with the conversation, so its sandbox is deleted */
	z.object({ action: z.literal('end') }),
]);
export type TemporaryAction = z.infer<typeof TemporaryAction>;

const AIAPI = {
	'ai/models': {
		GET: Models,
		/** Starts downloading a model */
		PUT: [ModelInit, Model],
	},
	'ai/models/:id': {
		GET: Model,
		PATCH: [ModelUpdate, Model],
		POST: [ModelAction, Model],
		DELETE: Model,
	},
	'ai/roles': {
		GET: Roles,
		PATCH: [RolesUpdate, Roles],
	},
	'ai/voice/prepare': {
		/** Loads the speech-to-text and text-to-speech models, so voice is ready when used */
		POST: [z.object({}), z.object({})],
	},
	'ai/hub': {
		GET: [HubSearch, HubRepo.array()],
	},
	'ai/hub/details': {
		GET: [z.object({ repo: HubRepoId }), HubDetails],
	},
	'users/:id/ai/conversations': {
		GET: Conversation.array(),
		PUT: [ConversationInit.extend({ id: z.uuid().optional() }), Conversation],
	},
	'ai/conversations/:id': {
		GET: Conversation.extend({ messages: Message.array() }),
		PATCH: [ConversationInit, Conversation],
		/** Sends a message and, for user messages, starts the response; returns the message and any pending response */
		PUT: [MessageInit, Message.array()],
		/** `message` is the new pending response, for `retry` and editing a user message, or the pending summary for `compact` */
		POST: [ConversationAction, z.object({ message: Message.optional() })],
		DELETE: Conversation,
	},
	'ai/conversations/:id/context': {
		/** How much of the model's context the conversation takes up. The model is never loaded for this. */
		GET: [ContextQuery, ContextUsage],
	},
	'ai/temporary/:id': {
		/** Starts a response, or a summary with `compact`, without saving anything; returns the pending message */
		PUT: [TemporaryInit, Message],
		POST: [TemporaryAction, z.object({})],
	},
	'ai/temporary/:id/context': {
		POST: [TemporaryContext, ContextUsage],
	},
	'ai/sandbox': {
		GET: z.object({ available: z.boolean() }),
	},
	'ai/approvals/:key': {
		/** How the requesting user approves a tool or tool group, with their choices for its fields */
		GET: ApprovalInfo,
	},
	'ai/sandbox/:id': {
		/** Lists the files in a conversation's sandbox, leaving out caches and tool folders */
		GET: [SandboxQuery, SandboxFiles],
	},
	'ai/sandbox/:id/attachments': {
		/** Starts uploading an attachment, finished by sending chunks to `/raw/ai/attachments` */
		PUT: [UploadInit, z.object({ token: z.string(), max_transfer_size: z.int().positive() })],
	},
	'users/:id/ai/memories': {
		GET: memory.List,
		PUT: [memory.Init, memory.Node],
	},
	'users/:id/ai/memories/:memory': {
		GET: memory.Node,
		PATCH: [memory.Update, memory.Node],
		DELETE: memory.Node,
	},
	'users/:id/ai/memory_updates': {
		GET: memory.Updates,
		/** Starts an update now */
		POST: [z.object({}), memory.Updates],
	},
	'users/:id/ai/timers': {
		GET: Timer.array(),
		PUT: [TimerInit, Timer],
	},
	'users/:id/ai/timers/:timer': {
		DELETE: Timer,
	},
} as const;

type AIAPI = typeof AIAPI;

declare module '@axium/core/api' {
	export interface $API extends AIAPI {}
}

Object.assign($API, AIAPI);

export const MessagesRemoved = z.object({
	conversationId: z.uuid(),
	ids: z.uuid().array(),
});
export interface MessagesRemoved extends z.infer<typeof MessagesRemoved> {}

/** Text appended to a field of a pending message */
export const Delta = z.object({
	conversationId: z.uuid(),
	messageId: z.uuid(),
	field: z.literal(['content', 'reasoning']),
	text: z.string(),
	/** The length of the field before `text`, in UTF-16 code units */
	position: z.int().nonnegative(),
});
export interface Delta extends z.infer<typeof Delta> {}

const AIServerToClient = {
	'ai.delta': [Delta],
	'ai.message': [Message],
	'ai.model': [Model],
	'ai.message.remove': [MessagesRemoved],
	'ai.model.remove': [ModelId],
	'ai.conversation': [Conversation],
	'ai.timer': [Timer],
	'ai.timer.remove': [TimerRemoved],
	'ai.memory_updates': [memory.Updates],
} as const;

declare module '@axium/core/socket' {
	export interface ServerToClient extends ParseFunctions<typeof AIServerToClient> {}
}

addServerToClient(AIServerToClient);
