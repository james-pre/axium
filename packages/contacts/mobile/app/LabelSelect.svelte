<!--
	@component
	Picks a label for a phone number, address and so on, from common ones or the user's own.
-->

<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import chevronDown from '@axium/mobile/icons/chevron-down';
	import pencil from '@axium/mobile/icons/pencil';
	import { attempt, promptText, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';

	let {
		value = $bindable(),
		suggestions,
		required = false,
		...rest
	}: {
		value?: string | null;
		suggestions: ('home' | 'work' | 'mobile' | 'main' | 'anniversary' | 'spouse' | 'child' | 'parent' | 'friend')[];
		required?: boolean;
		[key: string]: unknown;
	} = $props();

	async function writeLabel(): Promise<void> {
		const written = await promptText(text('contact.label'), value ?? '', text('contacts.mobile.set_label'));
		if (written !== null) value = written.trim() || null;
	}

	function choose(): Promise<void> {
		return showMenu(
			{ header: text('contact.label') },
			!required && { text: text('contacts.mobile.no_label'), selected: !value, action: () => (value = null) },
			...suggestions.map(suggestion => {
				const label = text(`contacts.mobile.labels.${suggestion}`);
				return { text: label, selected: value == label, action: () => (value = label) };
			}),
			{ icon: pencil, text: text('contacts.mobile.custom_label'), action: writeLabel }
		);
	}
</script>

<gridLayout rows="auto" columns="auto, auto" class="LabelSelect" {...rest} ontap={() => attempt(choose)}>
	<label col="0" class={value ? 'value' : 'value subtle'} text={value || text('contact.label')} />
	<Icon col="1" icon={chevronDown} size={10} marginLeft={6} verticalAlignment="middle" />
</gridLayout>

<style>
	.LabelSelect {
		padding: 6 4 2 4;
		horizontal-align: left;
	}

	.value {
		font-size: 14;
		color: var(--fg-accent);
	}
</style>
