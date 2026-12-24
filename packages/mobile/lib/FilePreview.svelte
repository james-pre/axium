<!--
	@component
	Shows the content of a file, or a way to open it in another app when its type can't be shown.
-->

<script lang="ts">
	import { iconForMime } from '@axium/mobile/icons';
	import { imageView } from '@axium/mobile/imageView';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { File, type CreateViewEventData } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import Icon from './Icon.svelte';
	import ProgressRing from './ProgressRing.svelte';
	import Video from './Video.svelte';

	const {
		type,
		stream,
		load,
		onopen,
	}: {
		type: string;
		/** Where videos are played from without downloading them first */
		stream?: string;
		/** Gets where the file is on the device */
		load(): Promise<string>;
		/** Opens the file in another app */
		onopen(): unknown;
	} = $props();

	const kind = type == 'application/pdf' ? 'pdf' : ['image', 'text', 'video', 'audio'].find(kind => type.startsWith(kind + '/'));
	const isMedia = kind == 'video' || kind == 'audio';

	let path = $state<string | null>(null),
		error = $state<string | null>(null),
		pdf: app.axium.files.PdfView | undefined;

	/** Shows a native view made from the downloaded file. */
	function create(event: CreateViewEventData, view: (context: android.content.Context, path: string) => android.view.View): void {
		try {
			event.view = view(event.context, path!);
		} catch (thrown) {
			error = errorMessage(thrown);
			event.view = new android.view.View(event.context);
		}
	}

	onDestroy(() => pdf?.close());

	if (kind && !(isMedia && stream))
		load()
			.then(loaded => (path = loaded))
			.catch(thrown => (error = errorMessage(thrown)));
</script>

{#if error}
	<label class="error list-message" text={text('mobile.preview.failed')} textWrap verticalAlignment="top" />
{:else if isMedia && (stream || path)}
	<Video src={stream ?? 'file://' + path} onerror={() => (error = text('mobile.preview.failed'))} />
{:else if kind && !path}
	<stackLayout verticalAlignment="middle">
		<ProgressRing size={40} horizontalAlignment="center" marginBottom={12} />
		<label class="subtle" text={text('generic.loading')} horizontalAlignment="center" />
	</stackLayout>
{:else if kind == 'image' && path}
	<placeholder class="content" oncreatingView={event => create(event, imageView)} />
{:else if kind == 'pdf' && path}
	<placeholder oncreatingView={event => create(event, (context, path) => (pdf = new app.axium.files.PdfView(context, path)))} />
{:else if kind == 'text' && path}
	<textView class="plain content text" text={File.fromPath(path).readTextSync()} editable={false} />
{:else}
	<stackLayout class="unavailable" verticalAlignment="middle">
		<Icon icon={iconForMime(type)} size={48} horizontalAlignment="center" />
		<label class="subtle" text={text('mobile.preview.unavailable')} horizontalAlignment="center" />
		<button text={text('mobile.preview.open_with')} horizontalAlignment="center" ontap={() => attempt(onopen)} />
	</stackLayout>
{/if}

<style>
	.content {
		margin: 8 16 16 16;
	}

	.text {
		font-family: monospace;
		font-size: 14;
	}

	.unavailable > * {
		margin-bottom: 16;
	}
</style>
