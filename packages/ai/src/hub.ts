import ByteSize from '@james-pre/byte-size';
import type * as ai from './common.js';

const hubURL = 'https://huggingface.co/';

/** How long Hugging Face may take to respond */
const timeout = Temporal.Duration.from({ seconds: 15 });

/** @param token A Hugging Face access token, for gated or private repositories */
async function hubFetch<T>(path: string, token?: string): Promise<T> {
	const response = await fetch(new URL(path, hubURL), {
		headers: token ? { Authorization: 'Bearer ' + token } : {},
		signal: AbortSignal.timeout(timeout.total('milliseconds')),
	});
	if (!response.ok) throw new Error(`Hugging Face: ${response.status} ${response.statusText}`);
	return (await response.json()) as T;
}

export async function search(query: string, token?: string): Promise<ai.HubRepo[]> {
	const params = new URLSearchParams({ search: query, filter: 'gguf', sort: 'downloads', direction: '-1', limit: '30' });
	for (const field of ['downloads', 'likes', 'lastModified']) params.append('expand[]', field);

	const results = await hubFetch<{ id: string; downloads?: number; likes?: number; lastModified?: string }[]>(
		'api/models?' + params.toString(),
		token
	);

	return results.map(result => ({
		id: result.id,
		downloads: result.downloads ?? 0,
		likes: result.likes ?? 0,
		modified: result.lastModified ? Temporal.Instant.from(result.lastModified) : undefined,
	}));
}

const sidecarNames = ['mmproj', 'mtp', 'dflash', 'eagle3', 'dspark'];

/** The quantization tag llama.cpp reads from a GGUF file name, and the name shared by the shards of a split file */
function parseFileName(path: string): { prefix: string; tag?: string } {
	const prefix = path.slice(0, -'.gguf'.length).replace(/-\d{5}-of-\d{5}$/i, '');
	const tag = /[-.]([A-Z0-9_]+)$/i.exec(prefix)?.[1].toUpperCase();
	return { prefix, tag };
}

function isModelFile(path: string): boolean {
	const name = path.toLowerCase().split('/').at(-1)!;
	return !name.includes('imatrix') && !sidecarNames.some(sidecar => name.includes(sidecar));
}

function fitOf(size: ByteSize, capacity: ai.MemoryUse): ai.Fit {
	const needed = Number(size) * 1.15;
	if (needed <= capacity.device.bytes) return 'device';
	if (needed <= capacity.device.add(capacity.host).bytes) return 'host';
	return 'none';
}

/** @param capacity Memory available for models on the host they would run on, used to say whether each quantization fits */
export async function details(repo: string, capacity: ai.MemoryUse, token?: string): Promise<ai.HubDetails> {
	const [info, tree] = await Promise.all([
		hubFetch<{ id: string; baseModels?: { relation?: string; models?: { id: string }[] } }>(
			`api/models/${repo}?expand[]=baseModels`,
			token
		),
		hubFetch<{ type: string; path: string; size: number; lfs?: { size: number } }[]>(
			`api/models/${repo}/tree/main?recursive=true`,
			token
		),
	]);

	const files = tree.filter(entry => entry.type == 'file' && entry.path.toLowerCase().endsWith('.gguf'));

	const projectors = files.filter(file => file.path.toLowerCase().includes('mmproj'));
	const projectorSize = projectors.length ? Math.min(...projectors.map(file => file.lfs?.size ?? file.size)) : 0;

	const quants = new Map<string, ai.HubQuant & { prefix: string }>();

	for (const file of files) {
		if (!isModelFile(file.path)) continue;
		const parsed = parseFileName(file.path);
		if (!parsed.tag) continue;

		const existing = quants.get(parsed.tag);
		if (existing && existing.prefix != parsed.prefix) continue;

		const quant = existing ?? {
			tag: parsed.tag,
			prefix: parsed.prefix,
			files: [] as string[],
			size: ByteSize.from(projectorSize),
			fit: 'none' as ai.Fit,
		};
		quant.files.push(file.path);
		quant.size = quant.size.add(file.lfs?.size ?? file.size);
		quants.set(parsed.tag, quant);
	}

	const base = info.baseModels?.relation == 'quantized' ? info.baseModels.models?.[0]?.id : undefined;

	return {
		repo: info.id,
		base,
		quants: [...quants.values()]
			.map(({ prefix: _prefix, ...quant }) => ({ ...quant, fit: fitOf(quant.size, capacity) }))
			.sort((a, b) => ByteSize.compare(a.size, b.size)),
	};
}
