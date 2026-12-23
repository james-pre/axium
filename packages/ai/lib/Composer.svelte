<script lang="ts">
	import type * as ai from '@axium/ai/common';
	import { text } from '@axium/client';
	import { drag } from '@axium/client/attachments';
	import { forPath } from '@axium/core/icons';
	import { Icon, ProgressRing } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import { bytes as formatBytes } from 'utilium/format';
	import ModelOptions from './ModelOptions.svelte';
	import VoiceMode from './VoiceMode.svelte';
	import type { Recording } from '@axium/ai/client/voice';
	import voice from './voice.svelte.js';

	let {
		generating = false,
		models,
		model = $bindable(),
		reasoning = $bindable(),
		onsend,
		onstop,
		onoptions,
		onattach,
		ctrlEnter = false,
		admin = false,
	}: {
		generating?: boolean;
		/** Whether sending needs Ctrl+Enter, leaving Enter for new lines */
		ctrlEnter?: boolean;
		models: ai.Model[];
		model: string;
		reasoning: string;
		/** Lets the user send messages as the system */
		admin?: boolean;
		/** `options.voice` is whether the content was spoken in conversation mode */
		onsend(content: string, options?: Partial<Omit<ai.MessageInit, 'content'>>): Promise<unknown>;
		onstop?(): void;
		/** Called after the model or reasoning changes */
		onoptions?(): void;
		/**
		 * Uploads a file to the conversation's sandbox. Files can only be attached when this is given.
		 * @param path Relative to the attachments folder, keeping the folders of dropped folders
		 */
		onattach?(
			file: File,
			path: string,
			onProgress: (uploaded: number, total: number) => void,
			signal: AbortSignal
		): Promise<ai.Attachment>;
	} = $props();

	interface Upload {
		id: string;
		name: string;
		size: number;
		/** From 0 to 1 */
		progress: number;
		controller: AbortController;
		attachment?: ai.Attachment;
	}

	let uploads = $state<Upload[]>([]),
		fileInput = $state<HTMLInputElement>();

	const uploading = $derived(uploads.some(upload => !upload.attachment));

	interface PickedFile {
		file: File;
		path: string;
	}

	/** Files in dropped entries, with their paths relative to the drop */
	async function collectEntries(entries: Iterable<FileSystemEntry>, files: PickedFile[] = []): Promise<PickedFile[]> {
		for (const entry of entries) {
			if (entry.isFile) {
				const file = await new Promise<File>((entry as FileSystemFileEntry).file.bind(entry));
				files.push({ file, path: entry.fullPath.replace(/^\/+/, '') });
				continue;
			}

			const reader = (entry as FileSystemDirectoryEntry).createReader();
			const read = () => new Promise<FileSystemEntry[]>(reader.readEntries.bind(reader));
			for (let batch = await read(); batch.length; batch = await read()) await collectEntries(batch, files);
		}
		return files;
	}

	function attachFiles(files: Iterable<PickedFile>) {
		if (!onattach) return;
		for (const { file, path } of files) {
			if (!file.size) {
				toast('error', text('ai.attachments.empty', { name: path }));
				continue;
			}

			const upload: Upload = {
				id: crypto.randomUUID(),
				name: path,
				size: file.size,
				progress: 0,
				controller: new AbortController(),
			};
			uploads.push(upload);
			const tracked = uploads.at(-1)!;

			onattach(file, path, (uploaded, total) => (tracked.progress = uploaded / total), upload.controller.signal)
				.then(attachment => (tracked.attachment = attachment))
				.catch(error => {
					uploads = uploads.filter(existing => existing.id != upload.id);
					if (!upload.controller.signal.aborted) toast('error', error);
				});
		}
	}

	function removeUpload(upload: Upload) {
		upload.controller.abort();
		uploads = uploads.filter(existing => existing.id != upload.id);
	}

	let content = $state(''),
		asSystem = $state(false),
		sending = $state(false),
		recording = $state<Recording>(),
		transcribing = $state(false);

	async function startDictation() {
		voice.device.prepare();
		try {
			recording = await voice.device.record();
		} catch (error) {
			toast('error', text('ai.voice.microphone_error', { error: error instanceof Error ? error.message : String(error) }));
		}
	}

	async function finishDictation() {
		if (!recording) return;
		const current = recording;
		recording = undefined;
		transcribing = true;
		try {
			const transcript = await voice.device.transcribe(await current.stop());
			if (transcript) content = content.trim() ? content.trimEnd() + ' ' + transcript : transcript;
		} catch (error) {
			toast('error', error);
		} finally {
			transcribing = false;
		}
	}

	function cancelDictation() {
		recording?.cancel();
		recording = undefined;
	}

	$effect(() => cancelDictation);

	$effect(() => voice.useSender(async spoken => void (await onsend(spoken, { voice: true }))));

	async function send() {
		if (!content.trim() || generating || sending || uploading) return;
		sending = true;
		try {
			const attachments = uploads.map(upload => upload.attachment!);
			await onsend(content, {
				attachments: attachments.length ? $state.snapshot(attachments) : undefined,
				role: asSystem ? 'system' : 'user',
			});
			content = '';
			uploads = [];
			asSystem = false;
		} finally {
			sending = false;
		}
	}
</script>

<form
	class="composer"
	onsubmit={e => {
		e.preventDefault();
		void send();
	}}
	{@attach onattach &&
		drag.uploadTarget(text('ai.attachments.drop'), entries =>
			collectEntries(entries)
				.then(attachFiles)
				.catch(error => toast('error', error))
		)}
>
	{#if voice.state.conversation.active}
		<VoiceMode {generating} {onstop} />
	{:else}
		{#if uploads.length}
			<div class="uploads">
				{#each uploads as upload (upload.id)}
					<div class="upload">
						{#if upload.attachment}
							<Icon i={forPath(upload.name)} --size="14px" />
						{:else}
							<ProgressRing value={upload.progress} --size="14px" />
						{/if}
						<span class="name">{upload.name}</span>
						<span class="subtle">{formatBytes(upload.size)}</span>
						<button
							type="button"
							class="reset"
							title={text('ai.attachments.remove')}
							aria-label={text('ai.attachments.remove')}
							onclick={() => removeUpload(upload)}
						>
							<Icon i="xmark" --size="12px" />
						</button>
					</div>
				{/each}
			</div>
		{/if}
		<textarea
			onpaste={e => {
				if (!onattach || !e.clipboardData?.files.length) return;
				e.preventDefault();
				attachFiles(Array.from(e.clipboardData.files, file => ({ file, path: file.name })));
			}}
			bind:value={content}
			placeholder={transcribing
				? text('ai.voice.transcribing')
				: recording
					? text('ai.voice.listening')
					: asSystem
						? text('ai.system_message.placeholder')
						: text('ai.placeholder')}
			enterkeyhint={ctrlEnter ? 'enter' : 'send'}
			onkeydown={e => {
				if (e.key == 'Escape' && recording) return cancelDictation();
				if (e.key != 'Enter' || e.shiftKey || e.isComposing) return;
				if (ctrlEnter && !e.ctrlKey && !e.metaKey) return;
				e.preventDefault();
				void send();
			}}></textarea>
		<div class="controls">
			{#if onattach}
				<input
					type="file"
					multiple
					hidden
					bind:this={fileInput}
					onchange={e => {
						attachFiles(Array.from(e.currentTarget.files ?? [], file => ({ file, path: file.name })));
						e.currentTarget.value = '';
					}}
				/>
				<button
					type="button"
					class="attach"
					title={text('ai.attachments.add')}
					aria-label={text('ai.attachments.add')}
					onclick={() => fileInput?.click()}
				>
					<Icon i="paperclip" />
				</button>
			{/if}
			{#if admin}
				<button
					type="button"
					class={['as-system', asSystem && 'active']}
					title={text('ai.system_message.toggle')}
					aria-label={text('ai.system_message.toggle')}
					aria-pressed={asSystem}
					onclick={() => (asSystem = !asSystem)}
				>
					<Icon i="server" />
				</button>
			{/if}
			<div class="options">
				<ModelOptions {models} bind:model bind:reasoning onchange={onoptions} />
			</div>
			{#if recording}
				<button
					type="button"
					class="reset cancel"
					title={text('ai.voice.cancel')}
					aria-label={text('ai.voice.cancel')}
					onclick={cancelDictation}
				>
					<Icon i="xmark" />
				</button>
				<button
					type="button"
					class="dictate recording"
					title={text('ai.voice.finish')}
					aria-label={text('ai.voice.finish')}
					onclick={finishDictation}
				>
					<Icon i="check" />
				</button>
			{:else if voice.state.available.dictation}
				{#if voice.state.available.speech}
					<button
						type="button"
						class="dictate"
						title={text('ai.voice.conversation')}
						aria-label={text('ai.voice.conversation')}
						onclick={() => voice.startConversation()}
					>
						<Icon i="waveform-lines" />
					</button>
				{/if}
				<button
					type="button"
					class="dictate"
					title={text('ai.voice.dictate')}
					aria-label={text('ai.voice.dictate')}
					disabled={transcribing}
					onclick={startDictation}
				>
					<Icon i="microphone" />
				</button>
			{/if}
			{#if generating}
				<button type="button" class="send" title={text('ai.stop')} onclick={() => onstop?.()}>
					<Icon i="stop" />
				</button>
			{:else}
				<button
					type="submit"
					class={['send', !ctrlEnter && 'mobile-hide']}
					title={text('ai.send')}
					disabled={sending || uploading || !content.trim()}
				>
					<Icon i="arrow-up" />
				</button>
			{/if}
		</div>
	{/if}
</form>

<style>
	.composer {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		padding: 0.75em 0.75em 0.75em 1em;
		border-radius: 1.25em;
		background-color: var(--bg-alt);
		max-width: 50em;
		width: 100%;
		view-transition-name: ai-composer;
		container: ai-composer / inline-size;
	}

	.uploads {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5em;
	}

	.upload {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
		max-width: 100%;
		padding: 0.25em 0.5em;
		border-radius: 0.5em;
		background-color: var(--bg-strong);
		font-size: 0.85em;

		.name {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}

	textarea {
		border: none;
		background: none;
		padding: 0.25em 0;
		field-sizing: content;
		resize: none;
		min-height: 1lh;
		max-height: 12lh;
	}

	.controls {
		display: flex;
		align-items: center;
		gap: 0.75em;
	}

	.options {
		display: flex;
		flex: 1 1 auto;
		align-items: center;
		justify-content: flex-end;
		gap: 0.75em;
		min-width: 0;
	}

	.attach,
	.as-system,
	.dictate,
	.cancel,
	.send {
		flex-shrink: 0;
	}

	.attach,
	.as-system,
	.dictate {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.5em;
		border-radius: 0.5em;
		border: none;
		background: none;

		&.recording {
			background-color: var(--bg-error);
			animation: pulse 1.5s ease-in-out infinite;
		}

		&.active {
			background-color: var(--bg-strong);
		}

		&:disabled {
			opacity: 50%;
		}
	}

	.cancel {
		opacity: 69%;
	}

	@keyframes pulse {
		50% {
			opacity: 60%;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.dictate.recording {
			animation: none;
		}
	}

	.send {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.5em;
		border-radius: 0.5em;
		background-color: var(--bg-accent);
	}
</style>
