<!--
	@component
	One block of parsed Markdown, such as a paragraph or a list item.
-->

<script lang="ts">
	import Icon from './Icon.svelte';
	import copy from '@axium/mobile/icons/copy';
	import { attempt, copyText } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import type { Block } from '@axium/mobile/markdown';
	import type { Tokens } from 'marked';
	import type { Snippet } from 'svelte';
	import '@axium/mobile/richText';

	const {
		block,
		onlink,
		image,
		...rest
	}: {
		block: Block;
		/** Runs with where a link goes when the user taps it */
		onlink(href: string): unknown;
		image: Snippet<[Tokens.Image]>;
		[key: string]: unknown;
	} = $props();

	const indent = 22;

	const headingSizes = [22, 20, 18, 17, 16, 16];
</script>

<gridLayout
	columns="auto, auto, *"
	class="Block"
	marginTop={block.type == 'heading' ? 14 : block.tight ? 3 : 8}
	marginLeft={block.depth > 1 ? (block.depth - 1) * indent : 0}
	{...rest}
>
	{#if block.quotes}
		<stackLayout col="0" orientation="horizontal">
			{#each { length: block.quotes } as _}
				<stackLayout class="quote" />
			{/each}
		</stackLayout>
	{/if}
	{#if block.depth}
		<label col="1" class="marker" text={block.marker ?? ''} width={indent} verticalAlignment="top" />
	{/if}

	{#if block.type == 'text'}
		<richText col="2" class="text" tokens={block.tokens} onlink={event => attempt(() => onlink(event.href))} />
	{:else if block.type == 'heading'}
		<richText
			col="2"
			class="text heading-text"
			fontSize={headingSizes[block.level - 1]}
			tokens={block.tokens}
			onlink={event => attempt(() => onlink(event.href))}
		/>
	{:else if block.type == 'code'}
		{const { code } = $derived(block)}
		<stackLayout col="2" class="code">
			<gridLayout columns="*, auto" class="code-bar">
				<label col="0" class="language" text={block.language} verticalAlignment="middle" />
				<gridLayout
					col="1"
					class="copy"
					ontap={() => copyText(code)}
					accessible
					accessibilityRole={AccessibilityRole.Button}
					accessibilityLabel={text('mobile.forms.copy')}
				>
					<Icon icon={copy} size={14} />
				</gridLayout>
			</gridLayout>
			<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
				<label class="code-text" text={code.replaceAll('\t', '    ')} textWrap />
			</scrollView>
		</stackLayout>
	{:else if block.type == 'table'}
		{const { table } = $derived(block)}
		<scrollView col="2" orientation="horizontal" scrollBarIndicatorVisible={false}>
			<gridLayout
				class="table"
				horizontalAlignment="left"
				columns={table.header.map(() => 'auto').join(', ')}
				rows={[table.header, ...table.rows].map(() => 'auto').join(', ')}
			>
				{#each [table.header, ...table.rows] as cells, row}
					{#each cells as cell, column}
						<gridLayout {row} col={column} class={row ? 'cell' : 'cell header'}>
							<richText
								class="text cell-text"
								tokens={cell.tokens}
								textAlignment={cell.align ?? 'left'}
								onlink={event => attempt(() => onlink(event.href))}
							/>
						</gridLayout>
					{/each}
				{/each}
			</gridLayout>
		</scrollView>
	{:else if block.type == 'image'}
		<gridLayout col="2">
			{@render image(block.image)}
		</gridLayout>
	{:else}
		<stackLayout col="2" class="rule" />
	{/if}
</gridLayout>

<style>
	.text {
		font-size: 16;
		line-height: 3;
		link-color: var(--fg-strong);
		code-background-color: var(--bg-alt);
	}

	.heading-text {
		font-weight: bold;
		color: var(--fg-accent);
	}

	.marker {
		font-size: 16;
		opacity: 0.69;
	}

	.quote {
		width: 3;
		margin-right: 11;
		border-radius: 1.5;
		background-color: var(--bg-strong);
	}

	.code {
		background-color: var(--bg-menu);
		border-radius: 10;
	}

	.code-bar {
		padding: 2 2 0 14;
	}

	.language {
		font-size: 12;
		opacity: 0.69;
	}

	.copy {
		padding: 8 12;
	}

	.code-text {
		font-family: monospace;
		font-size: 13;
		padding: 0 14 12 14;
	}

	.table {
		border-width: 1 0 0 1;
		border-color: var(--border-accent-color);
	}

	.cell {
		padding: 6 10;
		border-width: 0 1 1 0;
		border-color: var(--border-accent-color);
	}

	.cell.header {
		background-color: var(--bg-alt);
		font-weight: bold;
	}

	.cell-text {
		font-size: 14;
		max-width: 260;
	}

	.rule {
		height: 1;
		margin: 8 0;
		background-color: var(--bg-strong);
	}
</style>
