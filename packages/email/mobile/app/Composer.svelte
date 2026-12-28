<script lang="ts">
	import { attachFiles, isEmpty, sendingAddresses, type Composition } from '@axium/email/client';
	import { detachFile, saveMessage, sendMessage } from '@axium/email/client/sync';
	import type { Attachment, Mailbox } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import Select from '@axium/mobile/components/Select';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { pickFiles, pickPhotos, takePhoto, type PickedFile } from '@axium/mobile/files';
	import camera from '@axium/mobile/icons/camera';
	import folders from '@axium/mobile/icons/folders';
	import image from '@axium/mobile/icons/image';
	import paperPlane from '@axium/mobile/icons/paper-plane';
	import paperclip from '@axium/mobile/icons/paperclip';
	import quoteLeft from '@axium/mobile/icons/quote-left';
	import trash from '@axium/mobile/icons/trash';
	import xmark from '@axium/mobile/icons/xmark';
	import { attempt, confirmAction, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { showModal } from '@nativescript-community/svelte-native';
	import { Application } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import AddressField from './AddressField.svelte';
	import AttachmentList from './AttachmentList.svelte';
	import { attachFile } from './attachments.svelte';
	import { attachmentSource } from './contents';
	import FilePicker from './FilePicker.svelte';
	import RichEditor from './RichEditor.svelte';
	import { findEmail, removeMessages, store, sync } from './store.svelte';
	import { deepClone } from 'utilium';

	const {
		id,
		initial,
		isNew,
		files = [],
		onclose,
		...rest
	}: {
		/** What the message is saved with */
		id: string;
		initial: Composition;
		/** Whether closing it without changes discards it */
		isNew: boolean;
		/** Files to attach right away */
		files?: PickedFile[];
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	type Field = 'to' | 'cc' | 'bcc';

	/** How long after the last change the draft is saved, in milliseconds */
	const saveDelay = 1500;

	const { user, settings } = store;

	const addresses = sendingAddresses(user);

	let composition = $state.raw(deepClone(initial)),
		editor = $state<ReturnType<typeof RichEditor>>(),
		fields = $state<Record<Field, ReturnType<typeof AddressField> | undefined>>({ to: undefined, cc: undefined, bcc: undefined }),
		suggestions = $state<Record<Field, Mailbox[]>>({ to: [], cc: [], bcc: [] }),
		showCc = $state(!!initial.cc.length),
		showBcc = $state(!!initial.bcc.length),
		choosesFrom = $state(addresses.length > 1),
		showFrom = $state(addresses.length > 1 || initial.from != addresses[0]),
		sending = $state(false),
		status = $state<'saving' | 'saved' | 'error'>();

	const images = new SvelteMap<string, string>();

	const attachments = $derived(findEmail(id)?.attachments ?? initial.attachments);
	const listed = $derived(attachments.filter(attachment => !attachment.inline));
	const suggesting = $derived((['to', 'cc', 'bcc'] as const).find(field => suggestions[field].length));

	function serialize({ attachments: _, draftId: _id, attachmentsFrom: _from, ...content }: Composition): string {
		return JSON.stringify(content);
	}

	const opened = serialize(composition);

	let saved = isNew ? '' : opened,
		/** Whether the message isn't a draft anymore, so it can't be saved again */
		finished = false,
		attachmentsChanged = false,
		timer: ReturnType<typeof setTimeout> | undefined,
		saving: Promise<unknown> = Promise.resolve();

	const isUntouched = () => !attachmentsChanged && serialize(composition) == opened;

	function change(changes: Partial<Composition>): void {
		composition = { ...composition, ...changes };
		clearTimeout(timer);
		if (serialize(composition) != saved) timer = setTimeout(() => void save().catch(() => {}), saveDelay);
	}

	/** Saves the draft after any save that is still running. */
	function save(force: boolean = false): Promise<void> {
		clearTimeout(timer);

		const result = saving.then(async () => {
			const current = composition;
			const serialized = serialize(current);
			if (finished || (!force && (serialized == saved || isEmpty(current, settings.signature)))) return;

			status = 'saving';
			try {
				await saveMessage(sync, user.id, id, current);
				saved = serialized;
				composition = { ...composition, draftId: id, attachmentsFrom: null };
				status = 'saved';
			} catch (error) {
				status = 'error';
				throw error;
			}
		});
		saving = result.catch(() => {});
		return result;
	}

	const requireDraft = () => (composition.draftId ? saving : save(true));

	/** Passes on what was typed but not added to the message yet, returning whether that worked. */
	async function commit(): Promise<boolean> {
		await editor?.flush();
		return [fields.to, fields.cc, fields.bcc].every(field => field?.commit() ?? true);
	}

	async function close(): Promise<void> {
		if (sending) return;
		await commit();
		clearTimeout(timer);
		const isDiscarded = isNew && isUntouched();

		if (isDiscarded || isEmpty(composition, settings.signature)) {
			await saving;
			await discardDraft();
		} else if (serialize(composition) != saved) {
			await save();
			toast(text('email.toast_draft_saved'));
		}
		finished = true;
		onclose();
	}

	async function discardDraft(): Promise<void> {
		finished = true;
		const draft = findEmail(id);
		if (draft) await removeMessages([draft]);
	}

	async function discard(): Promise<void> {
		if (!(isNew && isUntouched()) && !(await confirmAction(text('mobile.discard_edits'), text('mobile.discard')))) return;
		clearTimeout(timer);
		await saving;
		await discardDraft();
		onclose();
	}

	async function send(): Promise<void> {
		if (sending || !(await commit())) return;
		const { to, cc, bcc, subject } = composition;
		if (!to.length && !cc.length && !bcc.length) return toast(text('Composer.no_recipients'));
		if (!subject.trim() && !(await confirmAction(text('Composer.no_subject_confirm'), text('Composer.send'), false))) return;

		clearTimeout(timer);
		sending = true;
		try {
			await saving;
			await sendMessage(sync, user.id, id, composition);
			finished = true;
			const isWaiting = store.mailbox.unsent.has(id);
			toast(text(!isWaiting ? 'email.toast_sent' : sync.status == 'uploading' ? 'email.mobile.sending' : 'email.mobile.send_later'));
			onclose();
		} finally {
			sending = false;
		}
	}

	async function attach(picked: PickedFile[], inline: boolean = false): Promise<void> {
		if (!picked.length) return;
		attachmentsChanged = true;
		await requireDraft();
		for (const file of picked) {
			const attachment = await attachFile(sync, id, file, inline);
			if (!inline) continue;
			images.set(attachment.id, await attachmentSource(attachment));
			editor?.insertImage({ emailId: id, attachmentId: attachment.id, contentId: attachment.contentId!, name: attachment.filename });
		}
	}

	async function pickFromFiles(): Promise<void> {
		const items = await showModal<string[] | undefined, object>({
			page: FilePicker,
			props: { userId: user.id },
			fullscreen: false,
			animated: false,
		});
		if (!items?.length) return;
		attachmentsChanged = true;
		await requireDraft();
		await sync.write(() => attachFiles(id, items));
		await sync.pull();
	}

	function addMenu(): Promise<void> {
		return showMenu(
			{ icon: paperclip, text: text('email.attach'), action: async () => attach(await pickFiles()) },
			store.hasFiles && { icon: folders, text: text('email.attach_from_files'), action: pickFromFiles },
			{ icon: image, text: text('Composer.insert_image'), action: async () => attach(await pickPhotos(), true) },
			{ icon: camera, text: text('email.mobile.take_photo'), action: async () => attach(await takePhoto()) }
		);
	}

	async function detach(attachment: Attachment): Promise<void> {
		attachmentsChanged = true;
		await requireDraft();
		await detachFile(sync, id, attachment);
	}

	$effect(() => {
		for (const attachment of attachments) {
			if (!attachment.inline || images.has(attachment.id)) continue;
			attachmentSource(attachment).then(
				source => images.set(attachment.id, source),
				error => console.debug('Could not load an image in a draft:', error)
			);
		}
	});

	/** Saves what was typed before Android may stop the app. */
	async function suspend(): Promise<void> {
		await editor?.flush();
		if (!(isNew && isUntouched())) await save().catch(() => {});
	}

	Application.on(Application.suspendEvent, suspend);
	onDestroy(() => {
		clearTimeout(timer);
		Application.off(Application.suspendEvent, suspend);
	});

	if (initial.attachmentsFrom) void attempt(() => save(true));
	if (files.length) void attempt(() => attach($state.snapshot(files) as PickedFile[]));
</script>

{#snippet addressField(name: Field, label: string, focused: boolean)}
	<AddressField
		bind:this={fields[name]}
		value={composition[name]}
		{label}
		{focused}
		bind:suggestions={suggestions[name]}
		onchange={value => change({ [name]: value })}
	>
		{#if name == 'to'}
			{#if user.isAdmin && !showFrom}
				<label class="subtle toggle" text={text('Composer.from')} ontap={() => (showFrom = true)} />
			{/if}
			{#if !showCc}<label class="subtle toggle" text={text('Composer.cc')} ontap={() => (showCc = true)} />{/if}
			{#if !showBcc}<label class="subtle toggle" text={text('Composer.bcc')} ontap={() => (showBcc = true)} />{/if}
		{/if}
	</AddressField>
{/snippet}

<Overlay title={status ? text(`Composer.status_${status}`) : text('Composer.title')} onclose={close} {...rest}>
	{#snippet actions()}
		<IconButton icon={trash} label={text('Composer.discard')} size={18} ontap={discard} />
		{#if sending}
			<ProgressRing size={20} margin="10 12" verticalAlignment="middle" />
		{:else}
			<IconButton icon={paperPlane} class="accent" label={text('Composer.send')} ontap={send} />
		{/if}
	{/snippet}

	<gridLayout rows="auto, *">
		<stackLayout row="0">
			{#if showFrom}
				<gridLayout columns="auto, *" class="field">
					<label col="0" class="subtle field-label" text={text('Composer.from')} verticalAlignment="middle" />
					{#if choosesFrom}
						<Select
							col="1"
							title={text('Composer.from')}
							options={[...new Set([...addresses, composition.from]), ...(user.isAdmin ? [''] : [])].map(address => ({
								value: address,
								label: address || text('Composer.other_address'),
							}))}
							value={composition.from}
							onchange={address => (address ? change({ from: address }) : (choosesFrom = false))}
						/>
					{:else}
						<textField
							col="1"
							class="plain input"
							text={composition.from}
							keyboardType="email"
							autocapitalizationType="none"
							autocorrect={false}
							ontextChange={event => event.value != composition.from && change({ from: event.value })}
						/>
					{/if}
				</gridLayout>
			{/if}
			{@render addressField('to', text('Composer.to'), !initial.to.length && !initial.quote)}
			{#if showCc}{@render addressField('cc', text('Composer.cc'), false)}{/if}
			{#if showBcc}{@render addressField('bcc', text('Composer.bcc'), false)}{/if}
			<gridLayout columns="auto, *" class="field">
				<label col="0" class="subtle field-label" text={text('Composer.subject')} verticalAlignment="middle" />
				<textField
					col="1"
					class="plain input"
					text={composition.subject}
					maxLength={998}
					autocapitalizationType="sentences"
					ontextChange={event => event.value != composition.subject && change({ subject: event.value ?? '' })}
				/>
			</gridLayout>
		</stackLayout>

		<RichEditor
			row="1"
			bind:this={editor}
			content={initial.content}
			images={Object.fromEntries(images)}
			placeholder={text('email.mobile.write')}
			focused={!!initial.to.length}
			onchange={content => change({ content })}
		>
			{#snippet tools()}
				<IconButton icon={paperclip} size={18} label={text('email.attach')} ontap={addMenu} />
			{/snippet}
			{#snippet details()}
				{#if composition.quote}
					<gridLayout columns="auto, *, auto" class="quote">
						<Icon col="0" icon={quoteLeft} size={14} verticalAlignment="middle" />
						<label
							col="1"
							class="subtle quote-text"
							text={text(`Composer.quote_${composition.quote.kind}`)}
							verticalAlignment="middle"
						/>
						<IconButton
							col="2"
							icon={xmark}
							size={14}
							label={text('Composer.remove_quote')}
							ontap={() => change({ quote: null })}
						/>
					</gridLayout>
				{/if}
				{#if listed.length}
					<scrollView height={Math.min(listed.length, 3) * 56}>
						<AttachmentList attachments={listed} onremove={detach} margin="0 20 8 20" />
					</scrollView>
				{/if}
			{/snippet}
			{#if suggesting}
				<scrollView class="suggestions" verticalAlignment="top">
					<stackLayout>
						{#each suggestions[suggesting] as mailbox (mailbox.address)}
							<stackLayout class="suggestion" ontap={() => fields[suggesting!]?.add(mailbox)}>
								<label text={mailbox.name || mailbox.address} maxLines={1} />
								{#if mailbox.name}<label class="subtle" text={mailbox.address} maxLines={1} />{/if}
							</stackLayout>
						{/each}
					</stackLayout>
				</scrollView>
			{/if}
		</RichEditor>
	</gridLayout>
</Overlay>

<style>
	.field {
		padding: 0 20;
		border-bottom-width: 1;
		border-bottom-color: var(--border-alt-color);
	}

	.field-label {
		width: 56;
	}

	.input {
		padding: 10 0;
	}

	.toggle {
		padding: 12 0 12 14;
	}

	.quote {
		padding: 0 8 0 20;
	}

	.quote-text {
		margin-left: 10;
	}

	.suggestions {
		background-color: var(--bg-menu);
		border-bottom-width: 1;
		border-bottom-color: var(--border-accent-color);
	}

	.suggestion {
		padding: 10 20;
	}
</style>
