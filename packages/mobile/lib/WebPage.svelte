<!--
	@component
	Shows a web page from a string, as tall as its content where there is room for it.
	Its scripts only run with `scripts`. They get a `MessagePort` in a message event, for messages that are JSON strings.
-->

<script lang="ts">
	import { attempt } from '@axium/mobile/ui';
	import { WebPage } from '@axium/mobile/webPage';
	import type { CreateViewEventData } from '@nativescript/core';
	import { onDestroy, untrack } from 'svelte';

	const {
		html,
		scripts = false,
		onlink,
		onready,
		onmessage,
		...rest
	}: {
		html: string;
		/** Runs the page's scripts, which is only safe for pages that are part of the app */
		scripts?: boolean;
		/** Runs with where a link goes when the user taps it */
		onlink?(href: string): unknown;
		/** Runs once the page can receive messages */
		onready?(): void;
		onmessage?(message: any): void;
		[key: string]: unknown;
	} = $props();

	let page = $state.raw<WebPage>();

	function create(event: CreateViewEventData): void {
		page?.close();
		page = new WebPage(event.context, {
			scripts,
			onlink: href => void attempt(() => onlink?.(href)),
			onready: () => onready?.(),
			onmessage: message => onmessage?.(message),
		});
		event.view = page.view;
	}

	$effect(() => page?.load(html));

	export function post(message: unknown): void {
		page?.post(message);
	}

	/** Opens the keyboard for the page. */
	export function focus(): void {
		if (!page) return;
		page.view.requestFocus();
		const { INPUT_METHOD_SERVICE } = android.content.Context;
		const manager = page.view.getContext().getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager;
		manager.showSoftInput(page.view, 0);
	}

	// The view has to leave the window first
	onDestroy(() => {
		const closing = untrack(() => page);
		setTimeout(() => closing?.close());
	});
</script>

<placeholder oncreatingView={create} {...rest} />
