<script lang="ts">
	import { text } from '@axium/client';
	import { closeOnBackGesture } from '@axium/client/attachments';
	import { Icon } from '@axium/client/components';
	import { confirm } from '@axium/client/dialogs';
	import { toast, toastStatus } from '@axium/client/toast';
	import { apps } from '@axium/core/apps';
	import {
		attachFiles,
		attachmentURL,
		deleteEmails,
		forward as forwardOf,
		fromDraft,
		isEmpty,
		mailDomain,
		newMessage,
		removeAttachment,
		replyTo,
		saveDraft,
		send as sendMessage,
		uploadAttachment,
		type Author,
		type Composition,
	} from '@axium/email/client';
	import { InlineImage, inlineImageType, type Attachment, type Email } from '@axium/email/common';
	import type { RichTextDocument } from '@axium/rich-text';
	import { defineNode, RichText } from '@axium/rich-text/components';
	import { errorText } from 'ioium';
	import { tick } from 'svelte';
	import AddressChips from './AddressChips.svelte';
	import AttachmentList from './AttachmentList.svelte';
	import FilePicker from './FilePicker.svelte';

	const {
		user,
		signature,
		onSent,
		onDraftChanged,
	}: {
		user: Author;
		signature?: RichTextDocument | null;
		onSent?(email: Email): unknown;
		/** Called after a draft is saved or discarded */
		onDraftChanged?(): unknown;
	} = $props();

	interface Upload {
		name: string;
		uploaded: number;
		total: number;
		controller: AbortController;
	}

	const id = $props.id();

	const inlineImage = defineNode<InlineImage>({
		name: inlineImageType,
		schema: InlineImage,
		render: renderImage,
		text: image => `[${image.name}]`,
	});

	const hasFiles = apps.has('files');

	/** How long after the last change a draft is saved */
	const saveDelay = Temporal.Duration.from({ milliseconds: 1500 });

	let dialog = $state<HTMLDialogElement>(),
		editor = $state<ReturnType<typeof RichText>>(),
		addressFields = $state<Record<'to' | 'cc' | 'bcc', ReturnType<typeof AddressChips> | undefined>>({
			to: undefined,
			cc: undefined,
			bcc: undefined,
		}),
		fileInput = $state<HTMLInputElement>(),
		imageInput = $state<HTMLInputElement>();

	let composition = $state.raw<Composition>(newMessage(user)),
		uploads = $state<Upload[]>([]),
		showCc = $state(false),
		showBcc = $state(false),
		showFrom = $state(false),
		picking = $state(false),
		sending = $state(false),
		status = $state<'saving' | 'saved' | 'error'>(),
		draggedOver = $state(false),
		openCount = $state(0);

	/** What is saved on the server */
	let saved = '',
		/** What the message was when it was opened, to tell whether the user changed anything */
		opened = '',
		attachmentsChanged = false,
		isNewDraft = false,
		timer: ReturnType<typeof setTimeout> | undefined,
		saving: Promise<unknown> = Promise.resolve();

	function serialize({ attachments: _, ...content }: Composition): string {
		return JSON.stringify(content);
	}

	function isUntouched(): boolean {
		return !attachmentsChanged && serialize({ ...composition, draftId: null, attachmentsFrom: null }) == opened;
	}

	function change(changes: Partial<Composition>) {
		composition = { ...composition, ...changes };
		if (serialize(composition) == saved) return;
		clearTimeout(timer);
		timer = setTimeout(() => void save(), saveDelay.total('milliseconds'));
	}

	/** Save the draft after any save that is still running, returning its ID */
	function save(): Promise<string | null> {
		clearTimeout(timer);

		const result = saving.then(async () => {
			const serialized = serialize(composition);
			if (serialized == saved || isEmpty(composition, signature)) return composition.draftId;

			const current = composition;
			status = 'saving';
			try {
				const { id: draftId, attachments } = await saveDraft(user.id, current);
				saved = serialize({ ...current, draftId, attachmentsFrom: null });
				composition = { ...composition, draftId, attachmentsFrom: null };
				if (!current.draftId) composition = { ...composition, attachments };
				status = 'saved';
				onDraftChanged?.();
				return draftId;
			} catch (error) {
				status = 'error';
				throw error;
			}
		});

		saving = result.catch(error => console.warn('Could not save draft:', errorText(error)));
		return result;
	}

	/** The ID of the draft, which is saved first if it is new */
	async function requireDraft(): Promise<string> {
		if (composition.draftId) return composition.draftId;
		const { id: draftId, attachments } = await saveDraft(user.id, composition);
		composition = { ...composition, draftId, attachments, attachmentsFrom: null };
		saved = serialize(composition);
		onDraftChanged?.();
		return draftId;
	}

	/** On small screens the composer covers everything, so it is modal */
	function show() {
		if (matchMedia('(width < 700px)').matches) dialog?.showModal();
		else dialog?.show();
	}

	async function open(next: Composition) {
		if (dialog?.open && !(await finish())) return;
		composition = next;
		saved = next.draftId ? serialize(next) : '';
		opened = serialize({ ...next, draftId: null, attachmentsFrom: null });
		attachmentsChanged = false;
		isNewDraft = !next.draftId;
		status = undefined;
		showCc = !!next.cc.length;
		showBcc = !!next.bcc.length;
		showFrom = next.from != newMessage(user).from;
		openCount++;
		if (!dialog?.open) show();
		if (next.attachmentsFrom) void save().catch(error => toast('error', error));
		await tick();
		if (next.to.length) editor?.getEditor()?.commands.focus('start');
		else document.getElementById(`${id}-to`)?.focus();
	}

	export function compose() {
		void open(newMessage(user, signature));
	}

	export function editDraft(draft: Email) {
		if (dialog?.open && composition.draftId == draft.id) return editor?.getEditor()?.commands.focus();
		void open(fromDraft(user, draft));
	}

	export function reply(email: Email, all: boolean = false) {
		void open(replyTo(user, email, all, signature));
	}

	export function forward(email: Email) {
		void open(forwardOf(user, email, signature));
	}

	/** Pass on what was typed but not added to the message yet */
	function commitFields(): boolean {
		editor?.flush();
		return [addressFields.to, addressFields.cc, addressFields.bcc].every(field => field?.commit() ?? true);
	}

	/** Save or drop the message, returning whether it can be closed */
	async function finish(): Promise<boolean> {
		commitFields();
		clearTimeout(timer);
		if (isEmpty(composition, signature)) return true;
		if (sending) return false;
		if (uploads.length) {
			void toast('warning', text('Composer.uploads_running'));
			return false;
		}

		try {
			if (isNewDraft && isUntouched()) {
				await saving;
				if (composition.draftId) await deleteEmails(user.id, [composition.draftId]);
				onDraftChanged?.();
			} else if (serialize(composition) != saved) {
				await save();
				void toast('success', text('email.toast_draft_saved'));
			}
		} catch (error) {
			void toast('error', error);
			return false;
		}

		composition = newMessage(user, signature);
		return true;
	}

	/** Returns false if the message could not be saved, in which case it stays open */
	export async function close(): Promise<boolean> {
		if (!dialog?.open) return true;
		if (!(await finish())) return false;
		dialog?.close();
		return true;
	}

	export function isOpen(): boolean {
		return !!dialog?.open;
	}

	export function hasUnsavedChanges(): boolean {
		if (!dialog?.open) return false;
		editor?.flush();
		if (uploads.length) return true;
		return !isEmpty(composition, signature) && serialize(composition) != saved && !(isNewDraft && isUntouched());
	}

	async function onclose() {
		if (dialog?.open) return;
		if (!(await finish())) show();
	}

	async function send() {
		if (sending || !commitFields()) return;
		const { to, cc, bcc, subject } = composition;
		if (!to.length && !cc.length && !bcc.length) return toast('warning', text('Composer.no_recipients'));
		if (uploads.length) return toast('warning', text('Composer.uploads_running'));
		if (!subject.trim() && !(await confirm(text('Composer.no_subject_confirm'), { confirmText: text('Composer.send') }))) return;

		clearTimeout(timer);
		sending = true;
		try {
			await saving;
			const email = await sendMessage(user.id, composition);
			composition = newMessage(user, signature);
			dialog?.close();
			void toast('success', text('email.toast_sent'));
			onSent?.(email);
		} catch (error) {
			void toast('error', error);
		} finally {
			sending = false;
		}
	}

	async function discard() {
		commitFields();
		clearTimeout(timer);
		for (const { controller } of uploads) controller.abort();
		await saving;
		const { draftId } = composition;
		composition = newMessage(user, signature);
		dialog?.close();
		if (!draftId) return;
		await toastStatus(
			deleteEmails(user.id, [draftId]).then(() => onDraftChanged?.()),
			text('Composer.discarded')
		);
	}

	async function upload(files: Iterable<File>, inline: boolean = false) {
		attachmentsChanged = true;
		for (const file of files) {
			const controller = new AbortController();
			const progress: Upload = $state({ name: file.name, uploaded: 0, total: file.size, controller });
			uploads.push(progress);

			try {
				const draftId = await requireDraft();
				const attachment = await uploadAttachment(draftId, file, {
					contentId: inline ? `${crypto.randomUUID()}@${mailDomain()}` : undefined,
					signal: controller.signal,
					onProgress: uploaded => (progress.uploaded = uploaded),
				});
				if (composition.draftId != draftId) continue;
				composition = { ...composition, attachments: [...composition.attachments, attachment] };
				if (inline) insertImage(attachment);
			} catch (error) {
				if (!controller.signal.aborted) void toast('error', error);
			} finally {
				uploads = uploads.filter(other => other != progress);
			}
		}
	}

	function insertImage({ id: attachmentId, emailId, contentId, filename: name }: Attachment) {
		const data = { emailId, attachmentId, contentId, name };
		editor?.getEditor()?.chain().focus().insertContent({ type: inlineImageType, attrs: { data } }).run();
	}

	async function pick(items: string[]) {
		picking = false;
		attachmentsChanged = true;
		try {
			const draftId = await requireDraft();
			const attached = await attachFiles(draftId, items);
			if (composition.draftId != draftId) return;
			composition = { ...composition, attachments: [...composition.attachments, ...attached] };
		} catch (error) {
			void toast('error', error);
		}
	}

	async function remove(attachment: Attachment) {
		attachmentsChanged = true;
		try {
			await removeAttachment(attachment);
			composition = { ...composition, attachments: composition.attachments.filter(other => other.id != attachment.id) };
		} catch (error) {
			void toast('error', error);
		}
	}

	function isImage(file: File): boolean {
		return /^image\/(?:png|jpeg|gif|webp)$/.test(file.type);
	}

	function onpaste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length || event.clipboardData?.types.includes('text/html')) return;
		event.preventDefault();
		event.stopPropagation();
		void upload(files.filter(isImage), true);
		void upload(files.filter(file => !isImage(file)));
	}

	function ondrop(event: DragEvent) {
		draggedOver = false;
		if (!event.dataTransfer?.files.length) return;
		event.preventDefault();
		event.stopPropagation();
		void upload(event.dataTransfer.files);
	}

	function ondragover(event: DragEvent) {
		if (!event.dataTransfer?.types.includes('Files')) return;
		event.preventDefault();
		draggedOver = true;
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key != 'Enter' || !(event.ctrlKey || event.metaKey)) return;
		event.preventDefault();
		void send();
	}

	type EditorCommands = NonNullable<ReturnType<NonNullable<typeof editor>['getEditor']>>;

	const formatting: { icon: string; label: string; run(instance: EditorCommands): unknown }[] = [
		{ icon: 'bold', label: text('RichText.bold'), run: instance => instance.chain().focus().toggleBold().run() },
		{ icon: 'italic', label: text('RichText.italic'), run: instance => instance.chain().focus().toggleItalic().run() },
		{ icon: 'heading', label: text('Composer.heading'), run: instance => instance.chain().focus().toggleHeading({ level: 2 }).run() },
		{ icon: 'list-ul', label: text('Composer.bullet_list'), run: instance => instance.chain().focus().toggleBulletList().run() },
		{ icon: 'list-ol', label: text('Composer.ordered_list'), run: instance => instance.chain().focus().toggleOrderedList().run() },
		{ icon: 'quote-left', label: text('Composer.quote'), run: instance => instance.chain().focus().toggleBlockquote().run() },
	];

	const listed = $derived(composition.attachments.filter(attachment => !attachment.inline));
</script>

{#snippet renderImage({ data }: { data: InlineImage })}
	<img
		class="inline-image"
		src={attachmentURL({ emailId: data.emailId, id: data.attachmentId }, true)}
		alt={data.name}
		width={data.width ?? undefined}
	/>
{/snippet}

{#snippet addressField(name: 'to' | 'cc' | 'bcc')}
	<div class="field">
		<label for="{id}-{name}">{text(`Composer.${name}`)}</label>
		<AddressChips
			bind:this={addressFields[name]}
			id="{id}-{name}"
			userId={user.id}
			bind:value={() => composition[name], value => change({ [name]: value })}
		/>
		{#if name == 'to'}
			<span class="toggles subtle">
				{#if user.isAdmin && !showFrom}
					<button type="button" class="reset" onclick={() => (showFrom = true)}>{text('Composer.from')}</button>
				{/if}
				{#if !showCc}<button type="button" class="reset" onclick={() => (showCc = true)}>{text('Composer.cc')}</button>{/if}
				{#if !showBcc}<button type="button" class="reset" onclick={() => (showBcc = true)}>{text('Composer.bcc')}</button>{/if}
			</span>
		{/if}
	</div>
{/snippet}

<dialog
	bind:this={dialog}
	class={['Composer', draggedOver && 'drag-over']}
	aria-label={text('Composer.title')}
	onclose={() => void onclose()}
	{onkeydown}
	{ondrop}
	{ondragover}
	ondragleave={() => (draggedOver = false)}
	{@attach closeOnBackGesture}
>
	<div class="header">
		<strong>{text('Composer.title')}</strong>
		{#if status}
			<span class={['subtle', status == 'error' && 'failed']} role="status">{text(`Composer.status_${status}`)}</span>
		{/if}
		<button type="button" class="reset" title={text('Composer.close')} disabled={sending} onclick={close}>
			<Icon i="xmark" />
		</button>
	</div>

	{#if showFrom}
		<div class="field">
			<label for="{id}-from">{text('Composer.from')}</label>
			<input id="{id}-from" type="email" value={composition.from} onchange={event => change({ from: event.currentTarget.value })} />
		</div>
	{/if}
	{#key openCount}
		{@render addressField('to')}
		{#if showCc}{@render addressField('cc')}{/if}
		{#if showBcc}{@render addressField('bcc')}{/if}
	{/key}
	<div class="field">
		<label for="{id}-subject">{text('Composer.subject')}</label>
		<input
			id="{id}-subject"
			type="text"
			maxlength="998"
			value={composition.subject}
			oninput={event => change({ subject: event.currentTarget.value })}
		/>
	</div>

	<div class="body" onpastecapture={onpaste}>
		<RichText
			bind:this={editor}
			class="composer-editor"
			preset="email"
			nodes={[inlineImage]}
			delay={300}
			bind:content={() => composition.content, content => (composition = { ...composition, content })}
			onchange={() => change({})}
		/>
		{#if composition.quote}
			<details class="quote">
				<summary>{text(`Composer.quote_${composition.quote.kind}`)}</summary>
				<pre class="subtle">{composition.quote.introduction}</pre>
				<button type="button" onclick={() => change({ quote: null })}>{text('Composer.remove_quote')}</button>
			</details>
		{/if}
	</div>

	{#if listed.length || uploads.length}
		<div class="attachments">
			<AttachmentList attachments={listed} onremove={remove} />
			{#each uploads as { name, uploaded, total, controller }}
				<div class="upload">
					<span class="name">{name}</span>
					<progress value={uploaded} max={total}></progress>
					<button type="button" class="reset" title={text('generic.cancel')} onclick={() => controller.abort()}>
						<Icon i="xmark" --size="14px" />
					</button>
				</div>
			{/each}
		</div>
	{/if}

	<div class="toolbar" role="toolbar">
		<button type="button" class="icon-text send" onclick={send} disabled={sending}>
			<Icon i="paper-plane" />
			<span>{text('Composer.send')}</span>
		</button>
		<div class="formatting">
			{#each formatting as { icon, label, run }}
				<button
					type="button"
					class="reset"
					title={label}
					aria-label={label}
					onmousedown={event => event.preventDefault()}
					onclick={() => {
						const instance = editor?.getEditor();
						if (instance) run(instance);
					}}
				>
					<Icon i={icon} />
				</button>
			{/each}
		</div>
		<button type="button" class="reset" title={text('Composer.insert_image')} onclick={() => imageInput?.click()}>
			<Icon i="image" />
		</button>
		<button type="button" class="reset" title={text('email.attach')} onclick={() => fileInput?.click()}>
			<Icon i="paperclip" />
		</button>
		{#if hasFiles}
			<button type="button" class="reset" title={text('email.attach_from_files')} onclick={() => (picking = true)}>
				<Icon i="folders" />
			</button>
		{/if}
		<button type="button" class="reset discard" title={text('Composer.discard')} onclick={discard}>
			<Icon i="trash" />
		</button>
	</div>

	<input
		bind:this={fileInput}
		type="file"
		multiple
		hidden
		onchange={event => {
			void upload([...event.currentTarget.files!]);
			event.currentTarget.value = '';
		}}
	/>
	<input
		bind:this={imageInput}
		type="file"
		accept="image/png,image/jpeg,image/gif,image/webp"
		multiple
		hidden
		onchange={event => {
			void upload([...event.currentTarget.files!], true);
			event.currentTarget.value = '';
		}}
	/>
</dialog>

{#if picking}
	<FilePicker userId={user.id} onpick={pick} onclose={() => (picking = false)} />
{/if}

<style>
	dialog.Composer {
		flex-direction: column;
		gap: 0.5em;
		position: fixed;
		inset: auto 1em 1em auto;
		z-index: 10;
		margin: 0;
		width: min(38em, calc(100% - 2em));
		height: min(38em, calc(100dvh - var(--top-bar-height, 0px) - 2em));
		box-shadow: 0 0.5em 2em #0006;

		&[open] {
			display: flex;
		}
	}

	.header {
		display: flex;
		align-items: center;
		gap: 1em;

		button {
			display: inline-flex;
			margin-left: auto;
		}
	}

	.failed {
		color: var(--fg-error);
	}

	.field {
		display: flex;
		align-items: center;
		gap: 0.75em;
		border-bottom: var(--border-alt);
		padding-bottom: 0.25em;

		label {
			color: var(--fg-disabled);
			flex-shrink: 0;
		}

		> input {
			border: none;
			border-radius: 0;
			background: none;
			flex: 1;
			min-width: 0;
			padding: 0.25em 0;
		}
	}

	.toggles {
		display: flex;
		gap: 0.75em;
		flex-shrink: 0;

		button:hover {
			text-decoration: underline;
		}
	}

	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		padding: 0.5em 0;

		:global(.composer-editor) {
			flex: 1;
		}
	}

	:global(.inline-image) {
		max-width: 100%;
		vertical-align: bottom;
	}

	.quote {
		border-left: var(--border-accent);
		border-left-width: 3px;
		padding-left: 0.75em;

		pre {
			background: none;
			padding: 0;
			font-family: inherit;
			white-space: pre-wrap;
		}
	}

	.attachments {
		display: flex;
		flex-direction: column;
		gap: 0.5em;
		max-height: 8em;
		overflow-y: auto;
		flex-shrink: 0;
	}

	.upload {
		display: flex;
		align-items: center;
		gap: 0.75em;

		.name {
			max-width: 50%;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		progress {
			flex: 1;
		}
	}

	.toolbar {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 1.25em;

		button.reset {
			display: inline-flex;
			padding: 0.25em;
		}

		.send {
			font-weight: bold;
		}

		.discard {
			margin-left: auto;
		}
	}

	.formatting {
		display: flex;
		gap: 0.75em;
		padding-right: 1.25em;
		border-right: var(--border-accent);
	}

	@media (width < 700px) {
		dialog.Composer {
			inset: 0;
			width: 100%;
			height: 100dvh;
			max-width: none;
			max-height: none;
			border: none;
			border-radius: 0;

			&:not(:modal) {
				top: var(--top-bar-height, 0px);
				height: auto;
			}
		}

		.toolbar {
			gap: 0.75em;
		}

		.formatting {
			gap: 0.5em;
			padding-right: 0.75em;
		}
	}
</style>
