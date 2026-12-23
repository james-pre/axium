<script lang="ts">
	import { text } from '@axium/client';
	import { FormDialog, Icon, Popover } from '@axium/client/components';
	import { toast } from '@axium/client/toast';
	import type { User } from '@axium/core';
	import { decodeSubtitles, getAddOptions, guessLanguage, subtitlesLanguages } from '@axium/kino/client';
	import type { KinoSubtitles } from '@axium/kino/common';
	import * as locales from '@james-pre/locales';
	import type { SubtitlesState } from './subtitles.svelte.js';

	const { subtitles, user }: { subtitles: SubtitlesState; user?: Pick<User, 'id' | 'isAdmin'> } = $props();

	let canAdd = $state(false),
		dialog = $state<HTMLDialogElement>(),
		language = $state(''),
		hearingImpaired = $state(false);

	subtitles.load().catch(error => toast('error', error));
	getAddOptions().then(
		({ upload }) => (canAdd = upload),
		error => toast('error', error)
	);

	function choose(track: KinoSubtitles | null) {
		subtitles.choose(track).catch(error => toast('error', error));
	}

	function onPicked(event: Event & { currentTarget: HTMLInputElement }) {
		const name = event.currentTarget.files?.[0]?.name;
		if (name) language = guessLanguage(name) ?? language;
	}

	async function add(data: Record<string, FormDataEntryValue>) {
		const file = data.file as File;
		await subtitles.add({
			content: decodeSubtitles(await file.bytes()),
			language: String(data.language),
			hearing_impaired: hearingImpaired,
		});
		hearingImpaired = false;
	}
</script>

{#snippet mark(isSelected: boolean)}
	<span class={[!isSelected && 'unselected']}><Icon i="check" /></span>
{/snippet}

{#if subtitles.list.length || canAdd}
	<Popover class="subtitles-menu">
		{#snippet toggle()}
			<button class="reset icon-text" title={text('kino.subtitles.title')} aria-label={text('kino.subtitles.title')}>
				<Icon i={subtitles.selected ? 'solid/closed-captioning' : 'closed-captioning'} />
			</button>
		{/snippet}

		<button class="menu-item reset" onclick={() => choose(null)}>
			{@render mark(!subtitles.selected)}
			{text('kino.subtitles.off')}
		</button>
		{#each subtitles.list as track (track.id)}
			<div class="track">
				<button class="menu-item reset" disabled={!track.available} onclick={() => choose(track)}>
					{@render mark(subtitles.selected?.id == track.id)}
					<span>
						{subtitles.labels.get(track)}
						{#if !track.available}
							<span class="subtle">{text('kino.subtitles.unavailable')}</span>
						{/if}
					</span>
				</button>
				{#if track.userId && user && (track.userId == user.id || user.isAdmin)}
					<button
						class="reset"
						aria-label={text('kino.subtitles.delete')}
						title={text('kino.subtitles.delete')}
						onclick={() => subtitles.remove(track).catch(error => toast('error', error))}
					>
						<Icon i="trash" />
					</button>
				{/if}
			</div>
		{/each}
		{#if canAdd}
			<button class="menu-item reset" onclick={() => dialog?.showModal()}>
				<Icon i="plus" />
				{text('kino.subtitles.add')}
			</button>
		{/if}
	</Popover>

	<FormDialog bind:dialog submitText={text('kino.subtitles.add')} clearOnCancel submit={add}>
		{#snippet header()}
			<h3>{text('kino.subtitles.add')}</h3>
		{/snippet}

		<div>
			<label for="kino-subtitles-file">{text('kino.subtitles.file')}</label>
			<input id="kino-subtitles-file" name="file" type="file" accept=".srt,.vtt" required onchange={onPicked} />
		</div>
		<div>
			<label for="kino-subtitles-language">{text('kino.subtitles.language')}</label>
			<select id="kino-subtitles-language" name="language" required bind:value={language}>
				{#each subtitlesLanguages(locales.current) as { tag, name } (tag)}
					<option value={tag}>{name}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="kino-subtitles-sounds">{text('kino.subtitles.describes_sounds')}</label>
			<input id="kino-subtitles-sounds" type="checkbox" bind:checked={hearingImpaired} />
			<label class="checkbox" for="kino-subtitles-sounds">
				{#if hearingImpaired}<Icon i="check" --size="1.3em" />{/if}
			</label>
		</div>
	</FormDialog>
{/if}

<style>
	.track {
		display: flex;
		align-items: center;
		gap: 0.5em;

		> .menu-item {
			flex: 1 1 auto;
		}
	}

	.unselected {
		visibility: hidden;
	}

	:global(.subtitles-menu) {
		overflow-y: auto;
	}
</style>
