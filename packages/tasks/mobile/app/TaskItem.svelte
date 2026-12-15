<script lang="ts">
	import Icon from '@axium/mobile/components/Icon';
	import circleCheck from '@axium/mobile/icons/regular/circle-check';
	import circle from '@axium/mobile/icons/regular/circle';
	import calendar from '@axium/mobile/icons/regular/calendar';
	import { formatDue, isOverdue, type Task } from '@axium/tasks/common';
	import { text } from '@james-pre/locales';

	const { task, depth = 0, ontoggle, onlongPress }: { task: Task; depth?: number; ontoggle(): void; onlongPress?(): void } = $props();

	const timeZone = Temporal.Now.timeZoneId();
	const due = $derived(formatDue(task, timeZone));
	const description = $derived(task.description?.split('\n')[0]);
</script>

<gridLayout rows="auto" columns="auto, *" class="TaskItem" marginLeft={depth * 32} {onlongPress}>
	<gridLayout col="0" class="check" ontap={ontoggle}>
		<Icon icon={task.completed ? circleCheck : circle} size={22} class={task.completed ? 'accent' : ''} />
	</gridLayout>
	<stackLayout col="1" verticalAlignment="middle">
		<label
			class={task.completed ? 'summary completed' : 'summary'}
			text={task.summary || text('tasks.mobile.untitled')}
			textWrap={true}
		/>
		{#if due || description}
			<wrapLayout>
				{#if due}
					<gridLayout rows="auto" columns="auto, auto" class={isOverdue(task, timeZone) ? 'due overdue' : 'due'}>
						<Icon
							col="0"
							icon={calendar}
							size={12}
							class={isOverdue(task, timeZone) ? 'danger' : ''}
							verticalAlignment="middle"
						/>
						<label col="1" text={due} marginLeft={4} />
					</gridLayout>
				{/if}
				{#if description}
					<label class="subtle" text={description} />
				{/if}
			</wrapLayout>
		{/if}
	</stackLayout>
</gridLayout>

<style>
	.TaskItem {
		padding: 4 16 4 4;
	}

	.check {
		padding: 12;
	}

	.summary {
		font-size: 17;
	}

	.due {
		font-size: 13;
		padding: 2 8;
		margin: 4 8 0 0;
		border-radius: 10;
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.due.overdue {
		color: var(--fg-error);
		border-color: var(--fg-error);
	}

	.summary.completed {
		color: var(--fg-disabled);
		text-decoration: line-through;
	}
</style>
