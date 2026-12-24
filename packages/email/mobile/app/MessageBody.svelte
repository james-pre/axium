<script lang="ts">
	import { beforeQuote, displayDocument, hasRemoteImages, isTrusted } from '@axium/email/client';
	import { splitQuoted, type Email } from '@axium/email/common';
	import { isLightTheme } from '@axium/mobile/account';
	import Icon from '@axium/mobile/components/Icon';
	import ProgressRing from '@axium/mobile/components/ProgressRing';
	import WebPage from '@axium/mobile/components/WebPage';
	import ellipsis from '@axium/mobile/icons/ellipsis';
	import image from '@axium/mobile/icons/image';
	import { attempt, openLink } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, type EventData, type Label, type View } from '@nativescript/core';
	import { SvelteMap } from 'svelte/reactivity';
	import { attachmentSource, loadContent, savedContent } from './contents';
	import { store, updateSettings } from './store.svelte';

	const { email }: { email: Email } = $props();

	/** Attachments shown in the message, by ID */
	const sources = new SvelteMap<string, string>();

	let content = $state.raw(savedContent(email)),
		failed = $state(false),
		imagesAllowed = $state(false),
		showQuoted = $state(false),
		textColor = $state<string>();

	const trusted = $derived(isTrusted(email, store.settings));
	const html = $derived(content?.html ?? '');
	const unquoted = $derived(beforeQuote(html));
	/** Whether there is anything to show without the quoted message */
	const hasQuote = $derived(
		unquoted != html && (/<img /.test(unquoted) || !!unquoted.replaceAll(/<style>.*?<\/style>|<[^>]*>|&nbsp;/gs, '').trim())
	);
	const shown = $derived(hasQuote && !showQuoted ? unquoted : html);
	const blockedImages = $derived(!trusted && !imagesAllowed && hasRemoteImages(shown));
	const plain = $derived(splitQuoted(email.text ?? ''));

	const page = $derived(
		textColor &&
			displayDocument(
				{ ...email, html: shown },
				{
					showRemoteImages: trusted || imagesAllowed,
					theme: {
						colorScheme: isLightTheme() ? 'light' : 'dark',
						text: textColor,
						link: isLightTheme() ? '#1a56b0' : '#9ab8e8',
					},
					resolveAttachment: ({ id }) => sources.get(id) ?? '',
				}
			)
	);

	/** The message ID changes along with the content */
	$effect(() => {
		void email.messageId;
		loadContent(email).then(
			loaded => (content = loaded),
			error => {
				console.debug('Could not load a message:', error);
				failed = !content;
			}
		);
	});

	$effect(() => {
		if (!html.includes('"cid:')) return;
		for (const attachment of email.attachments) {
			if (!attachment.inline) continue;
			attachmentSource(attachment).then(
				source => sources.set(attachment.id, source),
				error => console.debug('Could not load an image in a message:', error)
			);
		}
	});

	/** Lets the user select text, and open addresses in it. */
	function setupText(event: EventData): void {
		const view = (event.object as Label).android as android.widget.TextView;
		const { Linkify } = android.text.util;
		view.setTextIsSelectable(true);
		Linkify.addLinks(view, Linkify.WEB_URLS | Linkify.EMAIL_ADDRESSES);
	}

	function trust(): Promise<void> {
		return updateSettings({ trustedSenders: [...store.settings.trustedSenders, email.from.address.toLowerCase()] });
	}
</script>

<stackLayout class="MessageBody" onloaded={event => (textColor = (event.object as unknown as View).style.color?.hex)}>
	{#if blockedImages}
		<stackLayout class="blocked">
			<gridLayout columns="auto, *">
				<Icon col="0" icon={image} size={16} verticalAlignment="top" marginTop={2} />
				<label col="1" class="subtle blocked-text" text={text('MessageBody.images_blocked')} textWrap />
			</gridLayout>
			<label class="link" text={text('MessageBody.show_images')} ontap={() => (imagesAllowed = true)} />
			{#if email.verification?.result == 'pass'}
				<label
					class="link"
					text={text('MessageBody.always_show', { address: email.from.address })}
					textWrap
					ontap={() => attempt(trust)}
				/>
			{/if}
		</stackLayout>
	{/if}

	{#if content?.html && page}
		<WebPage html={page} onlink={openLink} margin="0 20" />
	{:else if content || failed}
		{#if !content}<label class="subtle text" text={text('email.mobile.formatted_unavailable')} textWrap />{/if}
		<label class="text" text={plain.content} textWrap onloaded={setupText} />
		{#if showQuoted && plain.quoted}<label class="text subtle" text={plain.quoted} textWrap onloaded={setupText} />{/if}
	{:else}
		<ProgressRing size={24} margin="16 20" horizontalAlignment="left" />
	{/if}

	{#if content?.html ? hasQuote : plain.quoted}
		<gridLayout
			class="quote-toggle"
			horizontalAlignment="left"
			accessible
			accessibilityRole={AccessibilityRole.Button}
			accessibilityLabel={text('MessageBody.trimmed')}
			ontap={() => (showQuoted = !showQuoted)}
		>
			<Icon icon={ellipsis} size={16} />
		</gridLayout>
	{/if}
</stackLayout>

<style>
	.MessageBody {
		color: var(--fg-normal);
		padding: 4 0;
	}

	.text {
		padding: 4 20;
		font-size: 15;
		line-height: 3;
	}

	.blocked {
		margin: 0 20 10 20;
		padding: 10 14;
		border-radius: 8;
		background-color: var(--bg-alt);
	}

	.blocked-text {
		margin-left: 10;
	}

	.link {
		padding: 8 0 2 26;
		font-size: 15;
		color: var(--fg-accent);
	}

	.quote-toggle {
		margin: 8 20;
		padding: 1 12;
		border-radius: 10;
		background-color: var(--bg-accent);
	}
</style>
