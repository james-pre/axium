<script lang="ts">
	import { guessLanguage, subtitlesLanguages } from '@axium/kino/client';
	import Dialog from '@axium/mobile/components/Dialog';
	import Select from '@axium/mobile/components/Select';
	import * as locales from '@james-pre/locales';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';

	const { name }: { /** The file's name */ name: string } = $props();

	let language = $state(guessLanguage(name) ?? locales.current),
		hearingImpaired = $state(false);
</script>

<Dialog>
	<label class="title" text={text('kino.subtitles.add')} textWrap />
	<label class="subtle" text={name} textWrap marginBottom={12} />
	<label text={text('kino.subtitles.language')} />
	<Select
		title={text('kino.subtitles.language')}
		options={subtitlesLanguages(locales.current).map(option => ({ value: option.tag, label: option.name }))}
		value={language}
		onchange={picked => (language = picked)}
	/>
	<gridLayout rows="auto" columns="*, auto" marginTop={12}>
		<label col="0" text={text('kino.subtitles.describes_sounds')} textWrap verticalAlignment="middle" />
		<switch col="1" checked={hearingImpaired} oncheckedChange={event => (hearingImpaired = event.value)} />
	</gridLayout>
	<gridLayout rows="auto" columns="*, auto, auto" marginTop={16}>
		<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => closeModal(undefined)} />
		<button
			col="2"
			text={text('kino.subtitles.add')}
			marginLeft={8}
			ontap={() => closeModal({ language, hearing_impaired: hearingImpaired })}
		/>
	</gridLayout>
</Dialog>
