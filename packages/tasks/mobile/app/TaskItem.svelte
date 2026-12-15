<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import circleCheck from '@axium/mobile/icons/regular/circle-check';
	import circle from '@axium/mobile/icons/regular/circle';
	import { attempt } from '@axium/mobile/ui';
	import type { Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';
	import DueChip from './DueChip.svelte';
	import { chooseDue } from './due';
	import TaskEditor from './TaskEditor.svelte';

	const {
		task,
		depth = 0,
		mirror = false,
		active = false,
		isNew = false,
		ontoggle,
		onselect,
		ondone,
		onlongPress,
	}: {
		task: Task;
		depth?: number;
		/** Whether the task is only shown for context, so its completion can't be toggled here */
		mirror?: boolean;
		/** Whether the task is being edited */
		active?: boolean;
		/** Whether the task was just created, so that closing its editor empty deletes it */
		isNew?: boolean;
		ontoggle(): void;
		onselect(): void;
		ondone(): void;
		onlongPress?(): void;
	} = $props();

	const description = $derived(task.description?.split('\n')[0]);
</script>

<gridLayout rows="auto" columns="auto, *" class={active ? 'TaskItem active' : 'TaskItem'} marginLeft={depth * 32} {onlongPress}>
	<gridLayout
		col="0"
		class={mirror ? 'check mirror' : 'check'}
		verticalAlignment={active ? 'top' : 'middle'}
		ontap={mirror ? undefined : ontoggle}
	>
		<Icon icon={task.completed ? circleCheck : circle} size={22} class={task.completed ? 'accent' : ''} />
	</gridLayout>
	{#if active}
		<TaskEditor col="1" {task} {isNew} {ondone} />
	{:else}
		<!-- Behind the content, so that taps on the text select the task but taps on the due chip don't -->
		<stackLayout col="1" ontap={onselect} />
		<stackLayout col="1" verticalAlignment="middle">
			<label
				class={task.completed ? 'summary completed' : 'summary'}
				text={task.summary || text('tasks.mobile.untitled')}
				textWrap={true}
			/>
			{#if task.due || description}
				<wrapLayout>
					{#if task.due}
						<DueChip {task} ontap={() => attempt(() => chooseDue(task))} />
					{/if}
					{#if description}
						<label class="subtle" text={description} />
					{/if}
				</wrapLayout>
			{/if}
		</stackLayout>
	{/if}
</gridLayout>

<style>
	.TaskItem {
		padding: 4 16 4 4;
	}

	.TaskItem.active {
		background-color: var(--bg-alt);
	}

	.check {
		padding: 12;
	}

	.check.mirror {
		opacity: 0.69;
	}

	.summary {
		font-size: 17;
	}

	.summary.completed {
		color: var(--fg-disabled);
		text-decoration: line-through;
	}
</style>
