<!--
	@component
	Asks whether to change one time a recurring event happens or all of them.
-->

<script lang="ts">
	import { text } from '@axium/client';
	import { closeOnBackGesture } from '@axium/client/attachments';

	let dialog = $state<HTMLDialogElement>()!,
		title = $state(''),
		resolve: ((scope: 'one' | 'all' | null) => void) | undefined;

	/** Resolves with `null` if the user cancels. */
	export function choose(question: string): Promise<'one' | 'all' | null> {
		title = question;
		dialog.returnValue = '';
		dialog.showModal();
		const result = Promise.withResolvers<'one' | 'all' | null>();
		resolve = result.resolve;
		return result.promise;
	}
</script>

<dialog
	bind:this={dialog}
	id="event-scope"
	onclose={() => resolve?.((dialog.returnValue || null) as 'one' | 'all' | null)}
	{@attach closeOnBackGesture}
>
	<form method="dialog">
		<h3>{title}</h3>
		<button value="one">{text('calendar.recurring.this_event')}</button>
		<button value="all">{text('calendar.recurring.all_events')}</button>
		<button value="" class="cancel">{text('generic.cancel')}</button>
	</form>
</dialog>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 0.75em;
		min-width: 15em;
	}

	h3 {
		margin: 0 0 0.25em;
	}

	.cancel {
		margin-top: 0.5em;
	}
</style>
