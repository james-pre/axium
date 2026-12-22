<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import magnifyingGlass from '@axium/mobile/icons/magnifying-glass';
	import xmark from '@axium/mobile/icons/xmark';
	import { text } from '@james-pre/locales';

	let { value = $bindable(''), ...rest }: { value?: string; [key: string]: unknown } = $props();
</script>

<gridLayout rows="auto" columns="auto, *, auto" class="SearchField" {...rest}>
	<Icon col="0" icon={magnifyingGlass} size={16} class="subtle" verticalAlignment="middle" />
	<textField
		col="1"
		class="plain"
		bind:text={value}
		hint={text('contacts.mobile.search')}
		autocorrect={false}
		autocapitalizationType="none"
		returnKeyType="search"
	/>
	{#if value}
		<gridLayout col="2" class="clear" ontap={() => (value = '')}>
			<Icon icon={xmark} size={14} verticalAlignment="middle" />
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.SearchField {
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-alt-color);
		border-radius: 24;
		padding: 2 16;
	}

	.clear {
		padding: 8;
	}
</style>
