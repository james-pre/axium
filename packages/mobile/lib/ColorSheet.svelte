<script lang="ts">
	import { builtinColors, encodeColor } from '@axium/core/color';
	import { backgroundColor } from '@axium/mobile/color';
	import check from '@axium/mobile/icons/check';
	import pencil from '@axium/mobile/icons/pencil';
	import { text } from '@james-pre/locales';
	import { closeModal } from '@nativescript-community/svelte-native';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';

	const { value }: { value: string } = $props();

	const colors = builtinColors.map(color => encodeColor(color, true));
	const isBuiltin = colors.includes(value);

	let customizing = $state(false),
		written = $state(isBuiltin ? '' : '#' + value.slice(2));

	const custom = $derived(/^#?([0-9a-f]{6})$/i.exec(written.trim())?.[1].toLowerCase());
</script>

<Sheet keyboard={false}>
	<stackLayout class="ColorSheet">
		<label class="title" text={text('mobile.color.title')} />
		<wrapLayout horizontalAlignment="center">
			{#each colors as color}
				<gridLayout class="choice" style="background-color: {backgroundColor(color)}" ontap={() => closeModal(color)}>
					{#if color == value}
						<Icon icon={check} size={20} horizontalAlignment="center" verticalAlignment="middle" />
					{/if}
				</gridLayout>
			{/each}
			<gridLayout
				class="choice custom"
				style={isBuiltin ? '' : `background-color: ${backgroundColor(value)}`}
				ontap={() => (customizing = true)}
			>
				<Icon icon={pencil} size={18} horizontalAlignment="center" verticalAlignment="middle" />
			</gridLayout>
		</wrapLayout>
		{#if customizing}
			<gridLayout rows="auto" columns="auto, *, auto" class="custom-row">
				<stackLayout col="0" class="preview" verticalAlignment="middle" style={custom ? `background-color: #${custom}` : ''} />
				<textField
					col="1"
					bind:text={written}
					hint="#9494bf"
					autocorrect={false}
					autocapitalizationType="none"
					onreturnPress={() => custom && closeModal(encodeColor(custom))}
				/>
				<button
					col="2"
					text={text('generic.done')}
					isEnabled={!!custom}
					opacity={custom ? 1 : 0.5}
					ontap={() => custom && closeModal(encodeColor(custom))}
				/>
			</gridLayout>
		{/if}
	</stackLayout>
</Sheet>

<style>
	.ColorSheet {
		padding: 0 8 8 8;
	}

	.title {
		font-size: 18;
		margin-bottom: 12;
	}

	.choice {
		width: 48;
		height: 48;
		border-radius: 24;
		margin: 8;
	}

	.custom {
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.custom-row {
		margin-top: 12;
	}

	.preview {
		width: 32;
		height: 32;
		border-radius: 16;
		margin-right: 12;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.custom-row > Button {
		margin-left: 12;
	}
</style>
