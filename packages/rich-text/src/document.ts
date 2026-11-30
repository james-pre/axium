import * as z from 'zod';

export const RichTextMark = z.object({
	type: z.string(),
	attrs: z.record(z.string(), z.unknown()).optional(),
});
export interface RichTextMark extends z.infer<typeof RichTextMark> {}

export interface RichTextNode {
	type: string;
	attrs?: Record<string, unknown>;
	content?: RichTextNode[];
	marks?: RichTextMark[];
	text?: string;
}

export const RichTextNode: z.ZodType<RichTextNode> = z.object({
	type: z.string(),
	attrs: z.record(z.string(), z.unknown()).optional(),
	get content() {
		return z.array(RichTextNode).optional();
	},
	marks: z.array(RichTextMark).optional(),
	text: z.string().optional(),
});

export interface RichTextDocument extends RichTextNode {
	type: 'doc';
	content: RichTextNode[];
}

export const RichTextDocument: z.ZodType<RichTextDocument> = z.object({
	type: z.literal('doc'),
	content: z.array(RichTextNode),
});

export function emptyDocument(): RichTextDocument {
	return { type: 'doc', content: [{ type: 'paragraph' }] };
}
