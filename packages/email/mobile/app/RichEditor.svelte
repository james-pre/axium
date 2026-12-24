<!--
	@component
	The web's rich text editor with a native toolbar.
-->

<script lang="ts">
	import type { InlineImage } from '@axium/email/common';
	import { currentTheme } from '@axium/mobile/account';
	import IconButton from '@axium/mobile/components/IconButton';
	import WebPage from '@axium/mobile/components/WebPage';
	import type { IconData } from '@axium/mobile/icons';
	import bold from '@axium/mobile/icons/bold';
	import code from '@axium/mobile/icons/code';
	import heading from '@axium/mobile/icons/heading';
	import italic from '@axium/mobile/icons/italic';
	import link from '@axium/mobile/icons/link';
	import listOl from '@axium/mobile/icons/list-ol';
	import listUl from '@axium/mobile/icons/list-ul';
	import quoteLeft from '@axium/mobile/icons/quote-left';
	import strikethrough from '@axium/mobile/icons/strikethrough';
	import underline from '@axium/mobile/icons/underline';
	import { attempt, promptText } from '@axium/mobile/ui';
	import type { RichTextDocument } from '@axium/rich-text';
	import { text } from '@james-pre/locales';
	import type { Snippet } from 'svelte';
	import editorPage from '../editor/main.ts?webpage';
	import type { EditorCommand, EditorEvent } from '../editor/messages';

	const {
		content,
		images = {},
		placeholder = '',
		focused = false,
		onchange,
		children,
		details,
		tools,
		...rest
	}: {
		/** Only read when the editor opens */
		content: RichTextDocument;
		/** Sources for images shown in the content, by attachment ID */
		images?: Record<string, string>;
		placeholder?: string;
		/** Whether to open the keyboard for the editor */
		focused?: boolean;
		onchange(content: RichTextDocument): void;
		/** Shown over the editor */
		children?: Snippet;
		/** Shown above the toolbar */
		details?: Snippet;
		/** Shown at the start of the toolbar */
		tools?: Snippet;
		[key: string]: unknown;
	} = $props();

	const formatting: Record<string, { icon: IconData; label: string }> = {
		bold: { icon: bold, label: text('RichText.bold') },
		italic: { icon: italic, label: text('RichText.italic') },
		underline: { icon: underline, label: text('RichText.underline') },
		strikethrough: { icon: strikethrough, label: text('RichText.strike') },
		link: { icon: link, label: text('RichText.link') },
		heading: { icon: heading, label: text('Composer.heading') },
		'list-ul': { icon: listUl, label: text('Composer.bullet_list') },
		'list-ol': { icon: listOl, label: text('Composer.ordered_list') },
		'quote-left': { icon: quoteLeft, label: text('Composer.quote') },
		code: { icon: code, label: text('RichText.code') },
	};

	let page = $state<WebPage>(),
		ready = $state(false),
		active = $state<string[]>([]),
		flushing: PromiseWithResolvers<void> | undefined;

	function post(command: EditorCommand): void {
		page?.post(command);
	}

	function open(): void {
		post({ type: 'open', content: $state.snapshot(content) as RichTextDocument, theme: currentTheme(), placeholder });
		ready = true;
		if (focused) focus();
	}

	async function editLink(current: string): Promise<void> {
		const href = await promptText(text('email.mobile.insert_link'), current || 'https://', text('generic.ok'), {
			keyboardType: 'url',
			autocapitalizationType: 'none',
			autocorrect: false,
		});
		if (href !== null) post({ type: 'link', href: /^https?:\/\/$/.test(href.trim()) ? '' : href.trim() });
	}

	function receive(event: EditorEvent): void {
		switch (event.type) {
			case 'change':
				onchange(event.content);
				return;
			case 'formatting':
				active = event.icons;
				return;
			case 'editLink':
				void attempt(() => editLink(event.href));
				return;
			case 'focused':
				page?.focus();
				return;
			case 'flushed':
				onchange(event.content);
				flushing?.resolve();
				flushing = undefined;
		}
	}

	$effect(() => {
		if (ready) post({ type: 'images', sources: $state.snapshot(images) });
	});

	/** How long to wait for the editor's latest content, in milliseconds */
	const flushTimeout = 1000;

	/** Passes on changes that weren't passed to `onchange` yet. */
	export async function flush(): Promise<void> {
		if (!ready) return;
		flushing ??= Promise.withResolvers();
		const { promise, resolve } = flushing;
		post({ type: 'flush' });
		setTimeout(resolve, flushTimeout);
		await promise;
	}

	export function insertImage(image: InlineImage): void {
		post({ type: 'insertImage', data: image });
	}

	export function focus(): void {
		post({ type: 'focus' });
	}
</script>

<gridLayout rows="*, auto, auto" {...rest}>
	<gridLayout row="0">
		<WebPage bind:this={page} html={editorPage} scripts onready={open} onmessage={receive} />
		{@render children?.()}
	</gridLayout>
	<stackLayout row="1">{@render details?.()}</stackLayout>
	<gridLayout row="2" columns="auto, *" class="toolbar">
		<stackLayout col="0" orientation="horizontal">{@render tools?.()}</stackLayout>
		<scrollView col="1" orientation="horizontal" scrollBarIndicatorVisible={false}>
			<stackLayout orientation="horizontal">
				{#each Object.entries(formatting) as [name, { icon, label }] (name)}
					<IconButton
						{icon}
						{label}
						size={17}
						class={active.includes(name) ? 'accent' : ''}
						ontap={() => post({ type: 'format', icon: name })}
					/>
				{/each}
			</stackLayout>
		</scrollView>
	</gridLayout>
</gridLayout>

<style>
	.toolbar {
		padding: 2 8;
		border-top-width: 1;
		border-top-color: var(--border-alt-color);
		background-color: var(--bg-menu);
	}
</style>
