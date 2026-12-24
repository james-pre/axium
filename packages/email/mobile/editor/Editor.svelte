<!--
	@component
	The web's rich text editor, controlled by messages from the app.
-->

<script lang="ts">
	import themes from '@axium/client/themes' with { type: 'json' };
	import type { InlineImage } from '@axium/email/common';
	import { inlineImageType } from '@axium/email/common';
	import { actionContext, blockActions, inlineImageNode } from '@axium/email/formatting';
	import { emptyDocument, type RichTextDocument } from '@axium/rich-text';
	import { formattingActions, RichText } from '@axium/rich-text/components';
	import { tick, untrack } from 'svelte';
	import type { EditorCommand, EditorEvent } from './messages';

	const { port }: { port: MessagePort } = $props();

	let editor = $state<ReturnType<typeof RichText>>(),
		content = $state.raw<RichTextDocument>(),
		placeholder = $state(''),
		sources = $state<Record<string, string>>({});

	const image = inlineImageNode(renderImage);
	const actions = [...formattingActions(), ...blockActions()];

	function send(event: EditorEvent): void {
		port.postMessage(JSON.stringify(event));
	}

	function context() {
		return (
			editor && actionContext(editor, () => send({ type: 'editLink', href: editor?.getEditor()?.getAttributes('link').href ?? '' }))
		);
	}

	function useTheme(name: string): void {
		const variables: Record<string, string> = themes[name as keyof typeof themes] ?? {};
		for (const [variable, value] of Object.entries(variables)) document.documentElement.style.setProperty('--' + variable, value);
	}

	function setLink(href: string): void {
		const instance = editor?.getEditor();
		if (!instance) return;
		const chain = instance.chain().focus().extendMarkRange('link');
		if (!href) chain.unsetLink().run();
		else if (instance.state.selection.empty && !instance.isActive('link'))
			chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
		else chain.setLink({ href }).run();
	}

	async function focus(): Promise<void> {
		await tick();
		editor?.getEditor()?.view.focus();
		send({ type: 'focused' });
	}

	function receive(command: EditorCommand): void {
		switch (command.type) {
			case 'open':
				useTheme(command.theme);
				({ content, placeholder } = command);
				return;
			case 'images':
				Object.assign(sources, command.sources);
				return;
			case 'format': {
				const current = context();
				if (current) void actions.find(({ i }) => i == command.icon)?.run(current);
				return;
			}
			case 'link':
				setLink(command.href);
				return;
			case 'insertImage':
				editor
					?.getEditor()
					?.chain()
					.focus()
					.insertContent({ type: inlineImageType, attrs: { data: command.data } })
					.run();
				return;
			case 'focus':
				void focus();
				return;
			case 'flush':
				editor?.flush();
				send({ type: 'flushed', content: $state.snapshot(content) as RichTextDocument });
		}
	}

	function sendFormatting(): void {
		const current = context();
		if (current) send({ type: 'formatting', icons: actions.filter(action => action.active?.(current)).map(({ i }) => i) });
	}

	const isEmpty = $derived(!!content && JSON.stringify(content.content) == JSON.stringify(emptyDocument().content));

	$effect(() => {
		const instance = editor?.getEditor();
		if (!instance) return;
		instance.on('transaction', sendFormatting);
		return () => instance.off('transaction', sendFormatting);
	});

	port.onmessage = ({ data }) => untrack(() => receive(JSON.parse(data)));
</script>

{#snippet renderImage({ data }: { data: InlineImage })}
	<img src={sources[data.attachmentId]} alt={data.name} width={data.width ?? undefined} />
{/snippet}

{#if content}
	{#if isEmpty}<span class="placeholder">{placeholder}</span>{/if}
	<RichText
		bind:this={editor}
		class="editor"
		preset="email"
		nodes={[image]}
		actions={[]}
		delay={300}
		bind:content={() => content!, changed => (content = changed)}
		onchange={changed => send({ type: 'change', content: changed })}
	/>
{/if}

<style>
	:global {
		html,
		body {
			height: 100%;
			margin: 0;
			background: transparent;
			color: var(--fg-normal);
			font: 16px sans-serif;
			overflow-wrap: anywhere;
		}

		.editor {
			box-sizing: border-box;
			min-height: 100%;
			display: grid;
		}

		.editor .ProseMirror {
			box-sizing: border-box;
			padding: 12px 20px;
		}

		.editor img {
			max-width: 100%;
			vertical-align: bottom;
		}
	}

	.placeholder {
		position: absolute;
		padding: 12px 20px;
		line-height: 1.5;
		opacity: 0.6;
		pointer-events: none;
	}
</style>
