import { getConfig } from '@axium/core';
import type { Element } from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import * as http from 'node:http';
import * as https from 'node:https';
import type * as stream from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import * as zlib from 'node:zlib';
import { decodeUTF8 } from 'utilium';
import * as z from 'zod';
import * as tools from '../tools.js';
import { htmlToMarkdown } from './markdown.js';
import { checkLiteral, publicLookup } from './network.js';

/** Bytes read from a page, after decompression */
const maxBytes = 2 * 1024 * 1024;

/** Firefox's current major version estimated from its four-week release cycle */
const firefoxVersion = 140 + Math.floor(Temporal.Now.plainDateISO('UTC').since('2025-06-24').days / 28);

const encodings = ['gzip', 'deflate', 'br', ...('createZstdDecompress' in zlib ? ['zstd'] : [])];

/** The headers Firefox sends when navigating to a page */
function browserHeaders(): http.OutgoingHttpHeaders {
	return {
		'User-Agent': `Mozilla/5.0 (X11; Linux x86_64; rv:${firefoxVersion}.0) Gecko/20100101 Firefox/${firefoxVersion}.0`,
		Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
		'Accept-Language': 'en-US,en;q=0.5',
		'Accept-Encoding': encodings.join(', '),
		'Upgrade-Insecure-Requests': '1',
		'Sec-Fetch-Dest': 'document',
		'Sec-Fetch-Mode': 'navigate',
		'Sec-Fetch-Site': 'none',
		'Sec-Fetch-User': '?1',
	};
}

function decompress(response: http.IncomingMessage): stream.Readable {
	const encoding = response.headers['content-encoding']?.trim().toLowerCase();
	let decompressor: stream.Transform;
	switch (encoding) {
		case undefined:
		case '':
		case 'identity':
			return response;
		case 'gzip':
		case 'x-gzip':
			decompressor = zlib.createGunzip();
			break;
		case 'deflate':
			decompressor = zlib.createInflate();
			break;
		case 'br':
			decompressor = zlib.createBrotliDecompress();
			break;
		case 'zstd':
			decompressor = zlib.createZstdDecompress();
			break;
		default:
			response.resume();
			throw new Error(`The server used an unsupported encoding: ${encoding}`);
	}
	response.on('error', error => decompressor.destroy(error));
	return response.pipe(decompressor);
}

/** Cookies set while following redirects, by hostname */
type Cookies = Map<string, Map<string, string>>;

function keepCookies(cookies: Cookies, url: URL, response: http.IncomingMessage): void {
	for (const header of response.headers['set-cookie'] ?? []) {
		const [pair] = header.split(';');
		const separator = pair.indexOf('=');
		if (separator < 1) continue;
		const forHost = cookies.get(url.hostname) ?? new Map<string, string>();
		forHost.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
		cookies.set(url.hostname, forHost);
	}
}

function cookieHeader(cookies: Cookies, url: URL): string | undefined {
	const forHost = cookies.get(url.hostname);
	if (!forHost?.size) return;
	return Array.from(forHost, ([name, value]) => `${name}=${value}`).join('; ');
}

/** What to do when a site refuses automated reading, suggesting the Wayback Machine's latest copy */
function alternatives(url: URL): string {
	if (url.hostname == 'web.archive.org') return 'Use another source.';
	return `Use another source, open it with browse_url if you have that tool, or fetch an archived copy from https://web.archive.org/web/2id_/${url.href} (it may be out of date).`;
}

function failure(url: URL, response: http.IncomingMessage): Error {
	const status = response.statusCode ?? 0;
	if (response.headers['cf-mitigated'] == 'challenge') {
		return new Error(`${url.hostname} requires a browser check (CAPTCHA) that can't be passed automatically. ${alternatives(url)}`);
	}
	if (status == 429) return new Error(`${url.hostname} is limiting requests (429 Too Many Requests). ${alternatives(url)}`);
	if (status == 403)
		return new Error(
			`${url.hostname} refused the request (403 Forbidden), which may mean it blocks automated reading. ${alternatives(url)}`
		);
	return new Error(`The server responded with ${status} ${response.statusMessage ?? ''}`.trim());
}

interface Page {
	url: URL;
	type: string;
	body: string;
}

/** How long a site may send nothing */
const fetchTimeout = Temporal.Duration.from({ seconds: 15 });

async function fetchPublic(url: URL, signal: AbortSignal, redirects: number = 5, cookies: Cookies = new Map()): Promise<Page> {
	if (url.protocol != 'http:' && url.protocol != 'https:') throw new Error('Only http and https URLs can be fetched');

	checkLiteral(url.hostname);

	const headers = browserHeaders();
	const cookie = cookieHeader(cookies, url);
	if (cookie) headers.Cookie = cookie;

	const { promise, resolve, reject } = Promise.withResolvers<http.IncomingMessage>();
	const request = (url.protocol == 'https:' ? https : http).get(
		url,
		{ lookup: publicLookup, signal, timeout: fetchTimeout.total('milliseconds'), headers },
		resolve
	);
	request.on('error', reject);
	request.on('timeout', () => request.destroy(new Error('Timed out')));

	const response = await promise;

	keepCookies(cookies, url, response);

	const status = response.statusCode ?? 0;

	if (status >= 300 && status < 400 && response.headers.location) {
		response.resume();
		if (!redirects) throw new Error('Too many redirects');
		return await fetchPublic(new URL(response.headers.location, url), signal, redirects - 1, cookies);
	}

	if (status >= 400) {
		response.resume();
		throw failure(url, response);
	}

	const body = decompress(response);
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of body as AsyncIterable<Buffer>) {
		chunks.push(chunk);
		size += chunk.length;
		if (size < maxBytes) continue;
		body.destroy();
		response.destroy();
		break;
	}

	const type = response.headers['content-type'] ?? '';
	const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? 'utf-8';
	let decoder: TextDecoder;
	try {
		decoder = new TextDecoder(charset);
	} catch {
		decoder = new TextDecoder();
	}

	return { url, type: type.split(';')[0].trim().toLowerCase(), body: decoder.decode(Buffer.concat(chunks).subarray(0, maxBytes)) };
}

/** Content as the model reads it */
interface Readable {
	url: string;
	title?: string;
	/** The content's MIME type, for raw content */
	type?: string;
	text: string;
}

/** Recently fetched content by how it was read and the requested URL, so reading further into it doesn't fetch it again */
const recent = new Map<string, { expires: Temporal.Instant; readable: Readable }>();

/** How long content is kept */
const keepTime = Temporal.Duration.from({ minutes: 15 });
const keepCount = 32;

async function remembered(key: string, load: () => Promise<Readable>): Promise<Readable> {
	const now = Temporal.Now.instant();
	for (const [existing, entry] of recent) if (Temporal.Instant.compare(entry.expires, now) < 0) recent.delete(existing);

	const cached = recent.get(key);
	if (cached) return cached.readable;

	const readable = await load();
	recent.set(key, { expires: now.add(keepTime), readable });
	if (recent.size > keepCount) recent.delete(recent.keys().next().value!);
	return readable;
}

function isText(type: string): boolean {
	return type.startsWith('text/') || /json|xml|javascript|yaml|toml|csv/.test(type);
}

async function read(url: string, signal: AbortSignal): Promise<Readable> {
	return await remembered('read:' + url, async () => {
		const page = await fetchPublic(new URL(url), signal);

		if (page.type == 'text/html' || page.type == 'application/xhtml+xml') {
			const { title, markdown } = htmlToMarkdown(page.body, page.url);
			if (markdown.trim()) return { url: page.url.href, title, text: markdown };
			throw new Error(
				`${page.url.hostname} sent a page with no readable text, which may mean it needs JavaScript or blocks automated reading. ${alternatives(page.url)}`
			);
		}

		if (isText(page.type)) return { url: page.url.href, text: page.body };
		throw new Error(`Can't read ${page.type || 'this kind of content'}`);
	});
}

async function readRaw(url: string, signal: AbortSignal): Promise<Readable> {
	return await remembered('raw:' + url, async () => {
		const page = await fetchPublic(new URL(url), signal);
		if (page.type && !isText(page.type)) throw new Error(`Can't fetch ${page.type} as text`);
		return { url: page.url.href, type: page.type || undefined, text: page.body };
	});
}

/** Characters of content given to the model at once */
const partSize = 20_000;

/** The part of a page starting at `offset`, ending at a paragraph or line break where possible */
function part(page: Readable, offset: number) {
	let text = page.text.slice(offset, offset + partSize);
	if (offset + text.length < page.text.length) {
		const paragraph = text.lastIndexOf('\n\n');
		const line = text.lastIndexOf('\n');
		const breakAt = paragraph > partSize / 2 ? paragraph : line;
		if (breakAt > partSize / 2) text = text.slice(0, breakAt);
	}

	const end = offset + text.length;
	return {
		url: page.url,
		title: page.title,
		text,
		...(end < page.text.length && { next: end, length: page.text.length }),
	};
}

tools.add({
	name: 'fetch_url',
	description:
		"Reads a public web page or text file. HTML is converted to Markdown with only the page's main content. " +
		'Long pages are returned in parts: when a result has `next`, call again with it as `offset` to read further.',
	environment: 'web',
	access: 'read',
	input: z.object({
		url: z.url({ protocol: /^https?$/ }).describe('An absolute http or https URL'),
		offset: z.int().nonnegative().optional().describe('Where to continue reading, from `next` in an earlier result'),
	}),
	async run({ url, offset = 0 }, { signal }) {
		return part(await read(url, signal), offset);
	},
});

tools.add({
	name: 'fetch_url_raw',
	description:
		"Fetches the raw text at a public URL without converting it, such as JSON from an API, a feed, a data file or a page's HTML source. " +
		'Use fetch_url to read web pages. Long content is returned in parts: when a result has `next`, call again with it as `offset` to read further.',
	environment: 'web',
	access: 'read',
	input: z.object({
		url: z.url({ protocol: /^https?$/ }).describe('An absolute http or https URL'),
		offset: z.int().nonnegative().optional().describe('Where to continue reading, from `next` in an earlier result'),
	}),
	async run({ url, offset = 0 }, { signal }) {
		const content = await readRaw(url, signal);
		const text = content.text.slice(offset, offset + partSize);
		const end = offset + text.length;
		return {
			url: content.url,
			type: content.type,
			text,
			...(end < content.text.length && { next: end, length: content.text.length }),
		};
	},
});

/** Where the browser keeps its output and profile in the sandbox, which file listings leave out */
const browserFolder = '.cache/axium-browser';

/** How long a page may take to load */
const browserTimeout = Temporal.Duration.from({ seconds: 45 });

/** How long a page's scripts may think has passed before it is read */
const scriptTime = Temporal.Duration.from({ seconds: 10 });

/** How long the browser waits before reading a page that is still loading */
const loadTime = Temporal.Duration.from({ seconds: 30 });

/** Exits with this when the sandbox has no browser */
const missingBrowserExitCode = 127;

/** What `timeout` exits with when the page took too long */
const timeoutExitCode = 124;

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** Opens a page in headless Chromium in the sandbox, after its scripts run */
async function browse(url: string, sandbox: tools.Sandbox, signal: AbortSignal): Promise<string> {
	const command = `set -e
rm -rf ${browserFolder} && mkdir -p ${browserFolder}/profile
command -v chromium > /dev/null || exit ${missingBrowserExitCode}
timeout ${browserTimeout.total('seconds')} chromium --headless --no-sandbox --disable-gpu --disable-dev-shm-usage --no-first-run \\
	--disable-background-networking --disable-sync --disable-extensions --mute-audio \\
	--user-data-dir=${browserFolder}/profile --proxy-server="$https_proxy" \\
	--virtual-time-budget=${scriptTime.total('milliseconds')} --timeout=${loadTime.total('milliseconds')} --dump-dom ${quote(url)} > ${browserFolder}/page.html`;

	const result = await sandbox.run(command, { timeout: browserTimeout.add({ seconds: 15 }), signal });
	if (result.exitCode == missingBrowserExitCode) {
		throw new Error('The sandbox has no browser. An administrator can add chromium to the sandbox setup script.');
	}
	if (result.timedOut || result.exitCode == timeoutExitCode)
		throw new Error(`The page took longer than ${browserTimeout.total('seconds')} seconds to load`);
	if (result.exitCode !== 0) {
		const errors = result.stderr.trim().split('\n').slice(-5).join('\n');
		throw new Error('The browser failed' + (errors ? ':\n' + errors : ''));
	}

	return decodeUTF8(await sandbox.read(browserFolder + '/page.html', signal));
}

tools.add({
	name: 'browse_url',
	description:
		"Opens a public web page in a headless browser in the sandbox, running its JavaScript, and returns the page's main content as Markdown. " +
		'It is slower than fetch_url, so use it when fetch_url fails because a page needs JavaScript or a browser check. It cannot solve CAPTCHAs. ' +
		'Long pages are returned in parts: when a result has `next`, call again with it as `offset` to read further.',
	environment: 'sandbox',
	access: 'read',
	input: z.object({
		url: z.url({ protocol: /^https?$/ }).describe('An absolute http or https URL'),
		offset: z.int().nonnegative().optional().describe('Where to continue reading, from `next` in an earlier result'),
	}),
	async run({ url, offset = 0 }, { sandbox, signal, userId }) {
		if (!sandbox) throw new Error('The sandbox is not available');
		if (sandbox.network == 'none' || sandbox.network == 'packages') {
			throw new Error(
				'The sandbox can only reach package registries or nothing. The user can allow all public sites in their AI preferences under "Sandbox network access".'
			);
		}

		const page = await remembered(`browse:${userId}:${url}`, async () => {
			const html = await browse(url, sandbox, signal);
			const { title, markdown } = htmlToMarkdown(html, new URL(url));
			if (!markdown.trim()) throw new Error(`The page at ${url} has no readable text`);
			return { url, title, text: markdown };
		});

		return part(page, offset);
	},
});

interface SearchResult {
	title?: string;
	url: string;
	snippet?: string;
	published?: string;
}

const SearXNGResponse = z.object({
	results: z
		.object({
			url: z.string(),
			title: z.string().optional(),
			content: z.string().optional(),
			publishedDate: z.string().nullish(),
		})
		.array(),
});

async function searchSearXNG(instance: string, query: string, page: number, signal: AbortSignal): Promise<SearchResult[]> {
	const url = new URL('search', instance.replace(/\/?$/, '/'));
	url.searchParams.set('q', query);
	url.searchParams.set('format', 'json');
	url.searchParams.set('pageno', String(page));

	const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
	if (!response.ok) throw new Error(`The search service responded with ${response.status}`);

	const { results } = SearXNGResponse.parse(await response.json());
	return results.map(result => ({
		title: result.title,
		url: result.url,
		snippet: result.content,
		published: result.publishedDate ?? undefined,
	}));
}

function hasClass(element: Element, name: string): boolean {
	return element.attribs.class?.split(/\s+/).includes(name) ?? false;
}

/** The time between searches sent to DuckDuckGo */
const duckDuckGoSpacing = Temporal.Duration.from({ milliseconds: 1500 });

/** When the next DuckDuckGo search may be sent */
let nextDuckDuckGo = Temporal.Now.instant();

/** DuckDuckGo's HTML results, which needs no account or key */
async function searchDuckDuckGo(query: string, page: number, signal: AbortSignal): Promise<SearchResult[]> {
	const now = Temporal.Now.instant();
	const start = Temporal.Instant.compare(nextDuckDuckGo, now) > 0 ? nextDuckDuckGo : now;
	nextDuckDuckGo = start.add(duckDuckGoSpacing);
	if (start != now) await sleep(now.until(start).total('milliseconds'), undefined, { signal });

	const url = new URL('https://html.duckduckgo.com/html/');
	url.searchParams.set('q', query);
	if (page > 1) {
		url.searchParams.set('s', String((page - 1) * 10));
		url.searchParams.set('dc', String((page - 1) * 10 + 1));
	}

	const { body } = await fetchPublic(url, signal);
	const document = parseDocument(body);

	const results = DomUtils.findAll(element => hasClass(element, 'web-result') && !hasClass(element, 'result--ad'), document.children);
	if (!results.length && /anomaly|challenge/i.test(body)) {
		throw new Error('DuckDuckGo refused the search because it limits automated searches; try again later');
	}

	return results.flatMap(result => {
		const link = DomUtils.findOne(element => hasClass(element, 'result__a'), result.children);
		const href = link?.attribs.href;
		if (!link || !href) return [];

		const target = new URL(href, 'https://duckduckgo.com');
		const snippet = DomUtils.findOne(element => hasClass(element, 'result__snippet'), result.children);
		return [
			{
				title: DomUtils.textContent(link).trim(),
				url: (target.pathname == '/l/' && target.searchParams.get('uddg')) || target.href,
				snippet: snippet ? DomUtils.textContent(snippet).trim() : undefined,
			},
		];
	});
}

tools.add({
	name: 'search_web',
	description:
		'Searches the web. Returns titles, URLs and snippets; use fetch_url to read a result. ' +
		'Your training data stops at some point in the past, so search instead of answering from memory ' +
		'whenever the answer may have changed since then: news, recent events, current prices, scores, releases, or who holds a role.',
	environment: 'web',
	access: 'read',
	available() {
		const { search_url, search_fallback } = getConfig('@axium/ai');
		return !!search_url || search_fallback != 'none';
	},
	input: z.object({
		query: z.string().min(1).max(400).describe('What to search for, as you would type it into a search engine'),
		page: z.int().min(1).max(10).optional().describe('Result page, starting at 1'),
	}),
	async run({ query, page = 1 }, { signal }) {
		const { search_url, search_fallback } = getConfig('@axium/ai');
		if (search_url) return (await searchSearXNG(search_url, query, page, signal)).slice(0, 10);

		switch (search_fallback) {
			case 'duckduckgo':
				return (await searchDuckDuckGo(query, page, signal)).slice(0, 10);
			case 'none':
				throw new Error('No search engine is configured');
		}
	},
});
