import { attach, type AttachedFile } from '@axium/ai/client/sandbox';
import type { Attachment } from '@axium/ai/common';
import { attempt } from '@axium/mobile/ui';
import ByteSize from '@james-pre/byte-size';
import { text } from '@james-pre/locales';

export interface Upload {
	id: string;
	name: string;
	size: ByteSize;
	/** From 0 to 1 */
	progress: number;
	controller: AbortController;
	attachment?: Attachment;
}

/** Files added to the message being written */
export class Uploads {
	items = $state<Upload[]>([]);

	/** Whether some files aren't uploaded yet */
	get busy(): boolean {
		return this.items.some(upload => !upload.attachment);
	}

	get attachments(): Attachment[] {
		return this.items.map(upload => ({ ...upload.attachment! }));
	}

	/** @param conversationId Gives the conversation to add the files to, which may have to be made first */
	add(files: AttachedFile[], conversationId: () => Promise<string>): void {
		for (const file of files) void attempt(() => this.upload(file, conversationId));
	}

	protected async upload(file: AttachedFile, conversationId: () => Promise<string>): Promise<void> {
		if (!file.size) throw new Error(text('ai.attachments.empty', { name: file.name }));

		const id = crypto.randomUUID();
		const controller = new AbortController();
		this.items.push({ id, name: file.name, size: ByteSize.from(file.size), progress: 0, controller });
		const upload = this.items.at(-1)!;

		try {
			const onProgress = (uploaded: number, total: number) => (upload.progress = uploaded / total);
			upload.attachment = await attach(await conversationId(), file, file.name, onProgress, controller.signal);
		} catch (error) {
			this.drop(id);
			if (!controller.signal.aborted) throw error;
		}
	}

	protected drop(id: string): void {
		this.items = this.items.filter(upload => upload.id != id);
	}

	remove(upload: Upload): void {
		upload.controller.abort();
		this.drop(upload.id);
	}

	clear(): void {
		this.items = [];
	}
}
