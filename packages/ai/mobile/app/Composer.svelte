<script lang="ts">
	import type { SendOptions } from '@axium/ai/client/chat';
	import { reasoningChoices, toggledReasoning } from '@axium/ai/client/models';
	import type { Recording } from '@axium/ai/client/voice';
	import * as ai from '@axium/ai/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import { pickFiles, pickPhotos, takePhoto } from '@axium/mobile/files';
	import arrowUp from '@axium/mobile/icons/arrow-up';
	import camera from '@axium/mobile/icons/camera';
	import check from '@axium/mobile/icons/check';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import image from '@axium/mobile/icons/image';
	import lightbulb from '@axium/mobile/icons/lightbulb';
	import microphone from '@axium/mobile/icons/microphone';
	import paperclip from '@axium/mobile/icons/paperclip';
	import pen from '@axium/mobile/icons/pen';
	import plus from '@axium/mobile/icons/plus';
	import server from '@axium/mobile/icons/server';
	import stop from '@axium/mobile/icons/stop';
	import waveform from '@axium/mobile/icons/waveform-lines';
	import xmark from '@axium/mobile/icons/xmark';
	import type { SharedContent } from '@axium/mobile/sharing';
	import { attempt, errorMessage, focusField, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, type TextView } from '@nativescript/core';
	import { onDestroy, tick, untrack } from 'svelte';
	import { bytes } from 'utilium/format';
	import { Uploads } from './attachments.svelte';
	import { iconForFile } from './files';
	import type { ChatStart } from './screens.svelte';
	import { store } from './store.svelte';
	import voice from './voice.svelte';
	import VoiceMode from './VoiceMode.svelte';

	let {
		model = $bindable(),
		reasoning = $bindable(),
		editing,
		generating,
		isNew,
		initial,
		onsend,
		onstop,
		onedit,
		oncanceledit,
		onoptions,
		conversationId,
		...rest
	}: {
		model: string;
		reasoning: string;
		/** The sent message being changed, if any */
		editing: ai.Message | null;
		generating: boolean;
		/** Whether nothing was sent yet, which opens the keyboard */
		isNew: boolean;
		/** What a new conversation starts with */
		initial?: ChatStart;
		onsend(content: string, options: SendOptions): Promise<void>;
		onstop(): void;
		onedit(message: ai.Message, content: string): Promise<void>;
		oncanceledit(): void;
		/** Runs after the user chooses a model or reasoning */
		onoptions(): void;
		/** The conversation to add files to, which is made if there is none yet. Files can't be added without this. */
		conversationId?: () => Promise<string>;
		[key: string]: unknown;
	} = $props();

	const uploads = new Uploads();

	function textOf(shared?: SharedContent): string {
		if (!shared) return '';
		const lines = shared.text.includes(shared.subject) ? [shared.text] : [shared.subject, shared.text];
		return lines.filter(Boolean).join('\n');
	}

	let content = $state(textOf(initial?.shared)),
		hasStarted = !initial,
		asSystem = $state(false),
		sending = $state(false),
		recording = $state.raw<Recording<ArrayBuffer>>(),
		transcribing = $state(false),
		field = $state.raw<TextView>();

	const setup = $derived(store.setup);
	const models = $derived(setup?.models.models.filter(ai.isUsable) ?? []);
	const selected = $derived(models.find(option => option.id == model));
	const modelName = $derived(setup?.models.models.find(option => option.id == model)?.name ?? model);
	const choices = $derived(reasoningChoices(selected, reasoning));
	const reasoningLabel = $derived(choices.options.find(option => option.value == choices.value)?.label);
	const isAdmin = $derived(!!setup?.isAdmin);
	const canSend = $derived(!!content.trim() && !generating && !sending && !uploads.busy && !transcribing);

	/** What was written before editing a sent message, restored afterwards */
	let draft = '';

	$effect(() => {
		if (!editing) return;
		draft = untrack(() => content);
		content = editing.content;
		if (field) focusField({ eventName: 'edit', object: field });
		return () => (content = draft);
	});

	/** Adds shared files or starts talking, once it is known what the server supports. */
	$effect(() => {
		if (hasStarted || !setup) return;
		hasStarted = true;
		untrack(() => {
			if (initial!.shared?.files.length) {
				if (conversationId) uploads.add(initial!.shared.files, conversationId);
				else toast(text('ai.mobile.no_files'));
			}
			if (!initial!.voice) return;
			const { dictation, speech } = voice.state.available;
			if (dictation && speech) voice.startConversation();
			else toast(text('ai.mobile.no_voice'));
		});
	});

	async function send(): Promise<void> {
		if (!canSend) return;
		sending = true;
		try {
			if (editing) {
				await onedit(editing, content);
				oncanceledit();
				return;
			}
			const { attachments } = uploads;
			await onsend(content, { attachments: attachments.length ? attachments : undefined, role: asSystem ? 'system' : 'user' });
			content = '';
			uploads.clear();
			asSystem = false;
		} catch {
			// the conversation shows why
		} finally {
			sending = false;
		}
	}

	async function startDictation(): Promise<void> {
		voice.device.prepare();
		try {
			recording = await voice.device.record();
		} catch (error) {
			throw new Error(text('ai.voice.microphone_error', { error: errorMessage(error) }));
		}
	}

	async function finishDictation(): Promise<void> {
		if (!recording) return;
		const current = recording;
		recording = undefined;
		transcribing = true;
		try {
			const transcript = await voice.device.transcribe(await current.stop());
			if (!transcript) return;
			content = content.trim() ? content.trimEnd() + ' ' + transcript : transcript;
			await tick();
			field?.android?.setSelection(content.length);
		} finally {
			transcribing = false;
		}
	}

	function cancelDictation(): void {
		recording?.cancel();
		recording = undefined;
	}

	function chooseModel(): Promise<void> {
		return showMenu(
			{ header: text('ai.model') },
			...models.map(option => ({
				text: option.name,
				selected: option.id == model,
				action() {
					model = option.id;
					onoptions();
				},
			}))
		);
	}

	function setReasoning(value: string): void {
		reasoning = value;
		onoptions();
	}

	function chooseReasoning(): Promise<void> | void {
		if (!choices.options.length) return setReasoning(toggledReasoning(selected, !choices.enabled));
		return showMenu(
			{ header: text('ai.reasoning') },
			...choices.options.map(({ value, label }) => ({
				text: label,
				selected: value == choices.value,
				action: () => setReasoning(value),
			}))
		);
	}

	function add(): Promise<void> {
		const attach = conversationId && !editing ? conversationId : null;
		return showMenu(
			attach && { icon: camera, text: text('ai.mobile.take_photo'), action: async () => uploads.add(await takePhoto(), attach) },
			attach && { icon: image, text: text('ai.mobile.add_photos'), action: async () => uploads.add(await pickPhotos(), attach) },
			attach && { icon: paperclip, text: text('ai.attachments.add'), action: async () => uploads.add(await pickFiles(), attach) },
			isAdmin && {
				icon: server,
				text: text('ai.system_message.toggle'),
				selected: asSystem,
				action: () => (asSystem = !asSystem),
			}
		);
	}

	/** Lets a hardware keyboard send with Enter, or with Ctrl+Enter when the user prefers that. */
	function setupField(view: TextView): void {
		field = view;
		const { KeyEvent } = android.view;
		(view.android as android.widget.EditText).setOnKeyListener(
			new android.view.View.OnKeyListener({
				onKey(_view, code, event) {
					const isEnter = code == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN;
					if (!isEnter || event.isShiftPressed() || event.getDevice()?.isVirtual()) return false;
					if (setup?.preferences.ctrl_enter && !event.isCtrlPressed()) return false;
					void send();
					return true;
				},
			})
		);
		if (isNew) focusField({ eventName: 'open', object: view });
	}

	onDestroy(cancelDictation);
	$effect(() => voice.useSender(spoken => onsend(spoken, { voice: true })));
</script>

<stackLayout class="Composer" {...rest}>
	{#if voice.state.conversation.active}
		<VoiceMode {generating} {onstop} />
	{:else}
		{#if editing || asSystem}
			<gridLayout columns="auto, *, auto" class="mode">
				<Icon col="0" icon={editing ? pen : server} size={13} class="accent" verticalAlignment="middle" />
				<label
					col="1"
					class="mode-label"
					text={text(editing ? 'ai.mobile.editing' : 'ai.system_message.toggle')}
					verticalAlignment="middle"
				/>
				<IconButton
					col="2"
					icon={xmark}
					size={14}
					label={text('generic.cancel')}
					ontap={() => (editing ? oncanceledit() : (asSystem = false))}
				/>
			</gridLayout>
		{/if}

		{#if uploads.items.length}
			<scrollView orientation="horizontal" scrollBarIndicatorVisible={false}>
				<stackLayout orientation="horizontal" class="uploads">
					{#each uploads.items as upload (upload.id)}
						<gridLayout columns="auto, auto, auto, auto" class="upload">
							{#if upload.attachment}
								<Icon col="0" icon={iconForFile(upload.name)} size={14} verticalAlignment="middle" />
							{:else}
								<ProgressRing col="0" value={upload.progress} size={14} verticalAlignment="middle" />
							{/if}
							<label col="1" class="upload-name" text={upload.name} maxLines={1} verticalAlignment="middle" />
							<label col="2" class="subtle upload-size" text={bytes(upload.size)} verticalAlignment="middle" />
							<IconButton
								col="3"
								icon={xmark}
								size={12}
								label={text('ai.attachments.remove')}
								ontap={() => uploads.remove(upload)}
							/>
						</gridLayout>
					{/each}
				</stackLayout>
			</scrollView>
		{/if}

		<textView
			class="plain field"
			bind:text={content}
			hint={transcribing
				? text('ai.voice.transcribing')
				: recording
					? text('ai.voice.listening')
					: asSystem
						? text('ai.system_message.placeholder')
						: text('ai.placeholder')}
			autocapitalizationType="sentences"
			onloaded={event => setupField(event.object as TextView)}
		/>

		<gridLayout columns="auto, *, auto" class="controls">
			{#if (conversationId && !editing) || isAdmin}
				<IconButton col="0" icon={plus} label={text('ai.mobile.add')} ontap={add} />
			{/if}

			<flexboxLayout col="1" alignItems="center" visibility={recording ? 'collapse' : 'visible'}>
				<label
					class="model"
					text={modelName || text('ai.no_models')}
					maxLines={1}
					flexShrink={1}
					ontap={() => attempt(chooseModel)}
				/>
				<gridLayout columns="auto" class="chevron" flexShrink={0} ontap={() => attempt(chooseModel)}>
					<Icon icon={chevronDown} size={10} class="subtle" verticalAlignment="middle" />
				</gridLayout>
				<gridLayout
					flexShrink={0}
					columns="auto, auto"
					class={choices.enabled ? 'option' : 'option off'}
					accessible
					accessibilityRole={AccessibilityRole.Button}
					accessibilityLabel={text('ai.reasoning')}
					ontap={() => attempt(chooseReasoning)}
				>
					<Icon col="0" icon={lightbulb} size={14} class={choices.enabled ? 'accent' : ''} verticalAlignment="middle" />
					{#if choices.options.length && choices.value != 'default'}
						<label col="1" class="reasoning" text={reasoningLabel ?? ''} verticalAlignment="middle" />
					{/if}
				</gridLayout>
			</flexboxLayout>

			<stackLayout col="2" orientation="horizontal">
				{#if recording}
					<IconButton icon={xmark} label={text('ai.voice.cancel')} ontap={cancelDictation} />
					<IconButton icon={check} class="accent" label={text('ai.voice.finish')} ontap={finishDictation} />
				{:else if transcribing}
					<ProgressRing size={20} margin="10 12" verticalAlignment="middle" />
				{:else if voice.state.available.dictation && !editing}
					{#if voice.state.available.speech && !content.trim()}
						<IconButton icon={waveform} label={text('ai.voice.conversation')} ontap={() => voice.startConversation()} />
					{/if}
					<IconButton icon={microphone} label={text('ai.voice.dictate')} ontap={startDictation} />
				{/if}
				<gridLayout
					class={generating || canSend ? 'send' : 'send disabled'}
					verticalAlignment="middle"
					accessible
					accessibilityRole={AccessibilityRole.Button}
					accessibilityLabel={text(generating ? 'ai.stop' : 'ai.send')}
					ontap={() => (generating ? onstop() : void send())}
				>
					{#if sending}
						<ProgressRing size={18} horizontalAlignment="center" verticalAlignment="middle" />
					{:else}
						<Icon icon={generating ? stop : arrowUp} size={18} horizontalAlignment="center" verticalAlignment="middle" />
					{/if}
				</gridLayout>
			</stackLayout>
		</gridLayout>
	{/if}
</stackLayout>

<style>
	.Composer {
		margin: 4 12 12 12;
		padding: 6;
		border-width: 1;
		border-color: var(--border-accent-color);
		border-radius: 22;
		background-color: var(--bg-menu);
	}

	.field {
		padding: 8 12 4 12;
		max-height: 160;
	}

	.mode {
		padding: 2 4 2 12;
	}

	.mode-label {
		margin-left: 8;
		font-size: 14;
		color: var(--fg-accent);
	}

	.uploads {
		padding: 4;
	}

	.upload {
		margin-right: 6;
		padding: 0 0 0 10;
		border-radius: 10;
		background-color: var(--bg-alt);
	}

	.upload-name {
		margin: 0 8;
		max-width: 160;
		font-size: 14;
	}

	.upload-size {
		font-size: 12;
	}

	.option {
		height: 40;
		padding: 0 8;
	}

	.option.off {
		opacity: 0.5;
	}

	.model {
		padding: 10 6 10 8;
		font-size: 14;
	}

	.chevron {
		height: 40;
		padding-right: 8;
	}

	.reasoning {
		margin-left: 6;
		font-size: 14;
	}

	.send {
		width: 40;
		height: 40;
		border-radius: 20;
		background-color: var(--bg-accent);
	}

	.send.disabled {
		opacity: 0.5;
	}
</style>
