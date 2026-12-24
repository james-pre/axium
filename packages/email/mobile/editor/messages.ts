import type { RichTextDocument } from '@axium/rich-text';

/** What the app sends to the editor */
export type EditorCommand =
	| { type: 'open'; content: RichTextDocument; theme: string; placeholder: string }
	/** Sources for attachments shown in the content, by attachment ID */
	| { type: 'images'; sources: Record<string, string> }
	/** Runs the formatting action with an icon */
	| { type: 'format'; icon: string }
	/** Links the selected text, or removes the link when `href` is empty */
	| { type: 'link'; href: string }
	| { type: 'insertImage'; data: object }
	/** Puts the cursor in the editor, which is answered with `focused` */
	| { type: 'focus' }
	/** Asks for the latest content, which is answered with `flushed` */
	| { type: 'flush' };

/** What the editor sends to the app */
export type EditorEvent =
	| { type: 'change'; content: RichTextDocument }
	/** The icons of the formatting at the cursor */
	| { type: 'formatting'; icons: string[] }
	/** The user wants to add a link, or change the one at the cursor */
	| { type: 'editLink'; href: string }
	/** The cursor is in the editor, so the keyboard can open */
	| { type: 'focused' }
	| { type: 'flushed'; content: RichTextDocument };
