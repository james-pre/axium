import ByteSize from '@james-pre/byte-size';
import { text } from '@james-pre/locales';
import type {} from '../.locale.js';
import * as ai from '../common.js';

const namedLevels = ['default', 'none', ...ai.reasoningLevels] as const;

/** The display name of a reasoning level */
export function reasoningLevelName(level: string): string {
	return (namedLevels as readonly string[]).includes(level) ? text(`ai.reasoning_level.${level as (typeof namedLevels)[number]}`) : level;
}

export interface Choice {
	value: string;
	label: string;
}

/** How reasoning can be set for a model in a conversation */
export interface ReasoningChoices {
	/** Empty when the model only has on and off */
	options: Choice[];
	/** The chosen option, where the model's default level is `default` */
	value: string;
	/** Whether the model reasons */
	enabled: boolean;
}

export function reasoningChoices(model: ai.Model | undefined, reasoning: string): ReasoningChoices {
	const levels = model?.reasoningLevels ?? [];
	const defaultLevel = model && ai.defaultReasoning(model);
	const value = reasoning == defaultLevel ? 'default' : reasoning;
	const enabled = value == 'default' ? defaultLevel != 'none' : value != 'none';
	if (!levels.length) return { options: [], value, enabled };

	const values = ['none', ...levels].map(level => (level == defaultLevel ? 'default' : level));
	if (!values.includes('default')) values.unshift('default');
	if (!values.includes(value)) values.push(value);

	const defaultLabel = defaultLevel
		? text('ai.reasoning_default', { level: reasoningLevelName(defaultLevel) })
		: reasoningLevelName('default');
	const options = values.map(value => ({ value, label: value == 'default' ? defaultLabel : reasoningLevelName(value) }));
	return { options, value, enabled };
}

/** The setting that turns reasoning on or off, which is `default` whenever that already does */
export function toggledReasoning(model: ai.Model | undefined, on: boolean): string {
	const onByDefault = (model && ai.defaultReasoning(model)) != 'none';
	if (on == onByDefault) return 'default';
	return on ? 'high' : 'none';
}

/** The name of a level in a model's settings */
function settingName(model: ai.Model, level: string): string {
	if (level == 'high' && model.reasoningLevels?.length === 0) return text('ai.reasoning_on');
	return reasoningLevelName(level);
}

/** Choices for a model's default reasoning, where an empty value leaves it to the model */
export function defaultReasoningChoices(model: ai.Model): Choice[] {
	const levels = model.reasoningLevels;
	const values = !levels ? ['none'] : levels.length ? ['none', ...levels] : ['none', 'high'];
	const template = model.templateReasoning
		? text('ai.reasoning_template', { level: settingName(model, model.templateReasoning) })
		: text('ai.reasoning_level.default');

	return [{ value: '', label: template }, ...values.map(value => ({ value, label: settingName(model, value) }))];
}

/** What is known about a model's reasoning */
export function reasoningSummary(model: ai.Model): { levels: string; fallback?: string } {
	const levels = !model.reasoningLevels
		? text('ai.reasoning_unknown')
		: model.reasoningLevels.map(reasoningLevelName).join(', ') || text('ai.reasoning_toggle');
	const fallback = model.templateReasoning
		? text('ai.detail.template_default', { level: settingName(model, model.templateReasoning) })
		: undefined;
	return { levels, fallback };
}

/** The roles a model is used for */
export function rolesServedBy(id: string, models: ai.Model[], roles: ai.Roles): ai.Role[] {
	return ai.roles.filter(role => ai.resolveRole(models, roles, role)?.id == id);
}

export interface MemorySegment {
	label: string;
	size: ByteSize;
	/** The position of the model among the loaded ones, or nothing for everything else */
	index?: number;
}

export interface MemoryBar {
	name: string;
	used: ByteSize;
	total: ByteSize;
	segments: MemorySegment[];
}

export function loadedModels(models: ai.Model[]): ai.Model[] {
	return models.filter(model => model.memory?.current);
}

/** How much of each device's memory loaded models and everything else use */
export function memoryBars({ devices, host }: ai.DRAM, models: ai.Model[]): MemoryBar[] {
	const loaded = loadedModels(models);

	function bar({ name, total, used }: ai.Device, kind: 'device' | 'host', showModels: boolean): MemoryBar {
		const segments: MemorySegment[] = showModels
			? loaded.map((model, index) => ({ label: model.name, size: model.memory!.current![kind], index }))
			: [];
		const ours = ByteSize.sum(segments.map(segment => segment.size));
		if (used && used > ours) segments.push({ label: text('ai.ram.other'), size: used.subtract(ours) });

		return {
			name,
			total,
			used: used && used > ours ? used : ours,
			segments: segments.filter(segment => segment.size.bytes),
		};
	}

	return [
		...devices.map(device => bar(device, 'device', devices.length == 1)),
		bar({ ...host, name: text('ai.ram.host') }, 'host', true),
	];
}

/** The largest quantization that fits on a device, or the best alternative */
export function preferredQuant({ quants }: ai.HubDetails): string | undefined {
	return (quants.findLast(quant => quant.fit == 'device') ?? quants.find(quant => quant.fit == 'host') ?? quants[0])?.tag;
}

/** A name and unused ID for a model from a repository */
export function suggestModelNames(details: ai.HubDetails, quant: string | undefined, models: ai.Model[]): { id: string; name: string } {
	const name = ai.nameFromRepo(details.base ?? details.repo);
	const id = ai.modelIdFrom(name);
	const isTaken = models.some(model => model.id == id);
	return { name, id: isTaken && quant ? ai.modelIdFrom(`${name} ${quant}`) : id };
}

/** Why a new model can't have an ID, if it can't */
export function modelIdError(id: string, models: ai.Model[]): string | undefined {
	if (!id) return;
	const result = ai.ModelId.safeParse(id);
	if (!result.success) return result.error.issues[0].message;
	if (models.some(model => model.id == id)) return text('ai.add.id_taken');
}
