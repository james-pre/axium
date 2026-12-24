import { text } from '@axium/client';
import { InlineImage, inlineImageType } from '@axium/email/common';
import {
	defineNode,
	formattingActions,
	type CustomNode,
	type CustomNodeProps,
	type RichText,
	type RichTextAction,
	type RichTextContext,
} from '@axium/rich-text/components';
import type { Snippet } from 'svelte';

/** Images that are attached to a message and shown in its content */
export function inlineImageNode(render: Snippet<[CustomNodeProps<InlineImage>]>): CustomNode<InlineImage> {
	return defineNode<InlineImage>({ name: inlineImageType, schema: InlineImage, render, text: image => `[${image.name}]` });
}

/** Formatting that applies to whole paragraphs */
export function blockActions(): RichTextAction[] {
	return [
		{
			i: 'heading',
			text: text('Composer.heading'),
			run: ({ editor }) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
			active: ({ editor }) => editor.isActive('heading'),
		},
		{
			i: 'list-ul',
			text: text('Composer.bullet_list'),
			run: ({ editor }) => editor.chain().focus().toggleBulletList().run(),
			active: ({ editor }) => editor.isActive('bulletList'),
		},
		{
			i: 'list-ol',
			text: text('Composer.ordered_list'),
			run: ({ editor }) => editor.chain().focus().toggleOrderedList().run(),
			active: ({ editor }) => editor.isActive('orderedList'),
		},
		{
			i: 'quote-left',
			text: text('Composer.quote'),
			run: ({ editor }) => editor.chain().focus().toggleBlockquote().run(),
			active: ({ editor }) => editor.isActive('blockquote'),
		},
	];
}

/** The formatting shown in the composer's toolbar */
export function toolbarActions(): RichTextAction[] {
	return [...formattingActions().filter(({ i }) => i == 'bold' || i == 'italic'), ...blockActions()];
}

/** What to run formatting actions with from outside of the editor, or nothing until it is there */
export function actionContext(richText: ReturnType<typeof RichText>, editLink: () => void = () => {}): RichTextContext | undefined {
	const editor = richText.getEditor();
	return editor && { editor, text: '', wrapSelection: richText.wrapSelection, editLink };
}
