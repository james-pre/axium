<script lang="ts">
	import { formatDay, imageURL } from '@axium/kino/client';
	import type { ImageType } from '@axium/kino/common';
	import Overlay from '@axium/mobile/components/Overlay';
	import SavedImage from '@axium/mobile/components/SavedImage';
	import { text } from '@james-pre/locales';
	import { Screen } from '@nativescript/core';
	import type { Snippet } from 'svelte';
	import Poster from './Poster.svelte';

	const {
		title,
		context,
		oncontext,
		imagePath,
		imageType = 'poster',
		backdropPath,
		date,
		dateKind = 'released',
		overview,
		loaded,
		error,
		refreshing,
		onrefresh,
		onclose,
		bar,
		actions,
		children,
		...rest
	}: {
		title: string;
		/** Shown above the title, such as the show a season belongs to */
		context?: string;
		oncontext?(): void;
		imagePath?: string | null;
		imageType?: ImageType;
		backdropPath?: string | null;
		date?: Date | null;
		/** Whether the date is a release date or an air date */
		dateKind?: 'released' | 'aired';
		/** Left out entirely when undefined */
		overview?: string | null;
		loaded: boolean;
		error: string | null;
		refreshing: boolean;
		onrefresh(): void;
		onclose(): void;
		/** Buttons at the end of the bar */
		bar?: Snippet;
		actions?: Snippet;
		children?: Snippet;
		[key: string]: unknown;
	} = $props();

	const backdrop = $derived(imageURL(backdropPath ?? (imageType == 'still' ? imagePath : null), 'backdrop', 'w780'));
	const backdropHeight = Math.min((Screen.mainScreen.widthDIPs * 9) / 16, Screen.mainScreen.heightDIPs * 0.26);
	const dateText = $derived(
		date ? text(dateKind == 'aired' ? 'kino.aired' : 'kino.released', { date: formatDay(date) }) : text('kino.unreleased')
	);
</script>

<Overlay {onclose} {...rest} actions={bar}>
	{#if loaded}
		<pullToRefresh {refreshing} {onrefresh}>
			<scrollView>
				<stackLayout class="Detail">
					<gridLayout rows="auto">
						{#if backdrop}
							<SavedImage
								url={backdrop}
								height={backdropHeight}
								stretch="aspectFill"
								class="backdrop"
								verticalAlignment="top"
							/>
						{/if}
						<gridLayout rows="auto" columns="auto, *" class="header" paddingTop={backdrop ? backdropHeight * 0.55 : 8}>
							<Poster
								col="0"
								path={imagePath}
								type={imageType}
								size={imageType == 'poster' ? 'w342' : 'w300'}
								width={imageType == 'poster' ? 116 : 150}
								verticalAlignment="bottom"
								marginRight={16}
							/>
							<stackLayout col="1" verticalAlignment="bottom">
								{#if context}
									<label class="context" text={context} textWrap ontap={() => oncontext?.()} />
								{/if}
								<label class="title" text={title} textWrap />
								<label class="subtle" text={dateText} textWrap />
							</stackLayout>
						</gridLayout>
					</gridLayout>

					{@render actions?.()}

					{#if overview !== undefined}
						<label class="heading" text={text('kino.overview')} />
						<label class="overview" text={overview || text('kino.no_overview')} textWrap />
					{/if}

					{@render children?.()}
				</stackLayout>
			</scrollView>
		</pullToRefresh>
	{:else if error}
		<stackLayout class="list-message">
			<label class="error" text={error} textWrap />
			<button class="secondary" text={text('kino.mobile.retry')} horizontalAlignment="center" marginTop={16} ontap={onrefresh} />
		</stackLayout>
	{:else}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{/if}
</Overlay>

<style>
	.Detail {
		padding-bottom: 32;
	}

	.backdrop {
		opacity: 0.4;
	}

	.header {
		padding: 0 16;
	}

	.context {
		color: var(--fg-accent);
		font-size: 15;
	}

	.overview {
		margin: 0 16;
		line-height: 4;
	}
</style>
