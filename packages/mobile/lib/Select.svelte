<script lang="ts" generics="T">
	import chevron from '@axium/mobile/icons/chevron-down';
	import { showMenu, type MenuEntry } from '@axium/mobile/ui';
	import Icon from './Icon.svelte';

	const {
		title,
		options,
		value,
		onchange,
		isEnabled = true,
		compact = false,
		...rest
	}: {
		/** Shown above the options when picking */
		title: string;
		/** Options with a `group` are listed under that group's heading */
		options: { value: T; label: string; group?: string }[];
		value: T;
		onchange(value: T): unknown;
		isEnabled?: boolean;
		/** Sizes the field to its content instead of filling the width */
		compact?: boolean;
		[key: string]: unknown;
	} = $props();

	const selected = $derived(options.find(option => option.value === value));

	function open(): void {
		const entries: MenuEntry[] = [{ header: title }];
		let group: string | undefined;
		for (const option of options) {
			if (option.group && option.group != group) entries.push({ header: option.group });
			group = option.group;
			entries.push({
				text: option.label,
				selected: option.value === value,
				action: () => option.value !== value && onchange(option.value),
			});
		}
		void showMenu(...entries);
	}
</script>

<gridLayout
	{...rest}
	rows="auto"
	columns={compact ? 'auto, auto' : '*, auto'}
	class="Select"
	opacity={isEnabled ? 1 : 0.5}
	ontap={() => isEnabled && open()}
>
	<label col="0" text={selected?.label ?? ''} marginRight={compact ? 8 : 0} />
	<Icon col="1" icon={chevron} size={14} verticalAlignment="middle" />
</gridLayout>
