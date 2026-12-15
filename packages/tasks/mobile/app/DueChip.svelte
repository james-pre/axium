<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import xmark from '@axium/mobile/icons/xmark';
	import { formatDue, isOverdue, type Task } from '@axium/tasks/common';

	const {
		task,
		ontap,
		onclear,
		...rest
	}: {
		task: Task;
		ontap(): void;
		/** Shows a button that removes the due date */
		onclear?(): void;
		[key: string]: unknown;
	} = $props();

	const timeZone = Temporal.Now.timeZoneId();
	const overdue = $derived(isOverdue(task, timeZone));
</script>

<gridLayout rows="auto" columns="auto, auto" class={overdue ? 'DueChip overdue' : 'DueChip'} horizontalAlignment="left" {...rest}>
	<gridLayout col="0" rows="auto" columns="auto, auto" class="pick" {ontap}>
		<Icon col="0" icon={calendar} size={12} class={overdue ? 'danger' : ''} verticalAlignment="middle" />
		<label col="1" text={formatDue(task, timeZone)} marginLeft={4} verticalAlignment="middle" />
	</gridLayout>
	{#if onclear}
		<gridLayout col="1" class="clear" verticalAlignment="middle" ontap={onclear}>
			<Icon icon={xmark} size={10} class={overdue ? 'danger' : ''} verticalAlignment="middle" />
		</gridLayout>
	{/if}
</gridLayout>

<style>
	.DueChip {
		font-size: 13;
		margin: 4 8 0 0;
		border-radius: 10;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.DueChip.overdue {
		color: var(--fg-error);
		border-color: var(--fg-error);
	}

	.pick {
		padding: 2 8;
	}

	.clear {
		padding: 2 10 2 2;
	}
</style>
