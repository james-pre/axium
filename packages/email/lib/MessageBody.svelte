<script lang="ts">
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { beforeQuote, displayDocument, hasRemoteImages } from '@axium/email/client';
	import { splitQuoted, type Email } from '@axium/email/common';

	const {
		email,
		trusted,
		ontrust,
	}: {
		email: Email;
		/** Whether remote images are shown without asking */
		trusted: boolean;
		ontrust?(address: string): unknown;
	} = $props();

	/** Elements that mail clients put the replied message in */
	const quoteSelector = '.axium_quote, .gmail_quote_container, .gmail_quote, .protonmail_quote, .yahoo_quoted, blockquote[type="cite"]';

	let container = $state<HTMLDivElement>();
	let frame = $state<HTMLIFrameElement>();
	let height = $state(0);
	let imagesAllowed = $state(false);
	let quote = $state.raw<HTMLElement>();
	let showQuoted = $state(false);

	const body = $derived(splitQuoted(email.text ?? ''));
	const visibleHTML = $derived(showQuoted ? (email.html ?? '') : beforeQuote(email.html ?? ''));
	const blockedImages = $derived(!trusted && !imagesAllowed && hasRemoteImages(visibleHTML));

	const page = $derived.by(() => {
		if (!container || !email.html) return;
		const { color } = getComputedStyle(container);
		const isDark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
		return displayDocument(email, {
			showRemoteImages: trusted || imagesAllowed,
			theme: { colorScheme: isDark ? 'dark' : 'light', text: color, link: isDark ? '#9ab8e8' : '#1a56b0' },
		});
	});

	function findQuote(content: HTMLElement): HTMLElement | undefined {
		const found = content.querySelector<HTMLElement>(quoteSelector);
		if (!found) return;
		const rest = content.cloneNode(true) as HTMLElement;
		rest.querySelector(quoteSelector)!.remove();
		return rest.textContent?.trim() || rest.querySelector('img') ? found : undefined;
	}

	const observer = new ResizeObserver(resize);

	function resize() {
		const root = frame?.contentDocument?.documentElement;
		if (!root) return;
		const scrollbar = root.scrollWidth > root.clientWidth ? 16 : 0;
		height = Math.ceil(root.getBoundingClientRect().height) + scrollbar;
	}

	function onload() {
		const content = frame?.contentDocument?.body;
		if (!content) return;
		quote = findQuote(content);
		observer.disconnect();
		observer.observe(content);
		resize();
	}

	$effect(() => {
		if (quote) quote.hidden = !showQuoted;
		resize();
	});

	$effect(() => () => observer.disconnect());
</script>

<div class="MessageBody" bind:this={container}>
	{#if blockedImages}
		<div class="blocked">
			<Icon i="image" />
			<span>{text('MessageBody.images_blocked')}</span>
			<button type="button" onclick={() => (imagesAllowed = true)}>{text('MessageBody.show_images')}</button>
			{#if ontrust && email.verification?.result == 'pass'}
				<button type="button" onclick={() => ontrust(email.from.address)}>
					{text('MessageBody.always_show', { address: email.from.address })}
				</button>
			{/if}
		</div>
	{/if}

	{#if email.html}
		<iframe
			bind:this={frame}
			sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
			srcdoc={page}
			title={email.subject || text('email.no_subject')}
			style:height="{height}px"
			{onload}
		></iframe>
	{:else}
		<pre>{body.content}</pre>
	{/if}

	{#if email.html ? quote : body.quoted}
		<button type="button" class="quote-toggle" title={text('MessageBody.trimmed')} onclick={() => (showQuoted = !showQuoted)}>
			<Icon i="ellipsis" --size="14px" />
		</button>
		{#if showQuoted && !email.html}
			<pre class="subtle">{body.quoted}</pre>
		{/if}
	{/if}
</div>

<style>
	.MessageBody {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.5em;
		min-width: 0;
	}

	.blocked {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5em 0.75em;
		padding: 0.5em 0.75em;
		border-radius: 0.5em;
		background-color: var(--bg-alt);
		font-size: 0.9em;

		span {
			flex: 1;
			min-width: 10em;
		}
	}

	iframe {
		width: 100%;
		border: none;
		border-radius: 0.5em;
	}

	pre {
		background: none;
		padding: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-family: inherit;
		line-height: 1.5;
		margin: 0;
	}

	.quote-toggle {
		align-self: flex-start;
		display: inline-flex;
		padding: 0 0.5em;
		border-radius: 1em;
		background-color: var(--bg-accent);
	}
</style>
