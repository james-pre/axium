<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';

	interface Props extends Omit<HTMLInputAttributes, 'type'> {
		id: string;
		checked?: boolean;
		/** Whether to always look like a checkbox, for example to select items in a list */
		checkbox?: boolean;
	}

	let { id, checked = $bindable(false), checkbox, ...rest }: Props = $props();
</script>

<input {...rest} {id} type="checkbox" bind:checked />
<label for={id} class={['checkbox', !checkbox && 'switch']}><Icon i="check" --size="1.3em" /></label>

<style>
	label {
		flex-shrink: 0;
	}

	input:not(:checked) + label :global(.Icon) {
		visibility: hidden;
	}

	:global([feature~='input-checkbox-as-switch']) {
		.switch {
			width: 3.25em;
			height: 2em;
			border: 2px solid var(--fg-normal);
			border-radius: 1em;
			background-color: var(--bg-accent);

			:global(.Icon) {
				display: none;
			}

			&::before {
				content: '';
				width: 1em;
				height: 1em;
				border-radius: 50%;
				background-color: var(--fg-normal);
				translate: -0.625em;
			}

			@media not (prefers-reduced-motion) {
				transition:
					background-color 0.2s,
					border-color 0.2s;

				&::before {
					transition:
						translate 0.25s cubic-bezier(0.2, 0, 0, 1),
						scale 0.25s cubic-bezier(0.2, 0, 0, 1),
						background-color 0.2s;
				}
			}
		}

		input:checked + .switch {
			border-color: var(--fg-strong);
			background-color: var(--fg-strong);

			&::before {
				background-color: var(--bg-accent);
				translate: 0.625em;
				scale: 1.5;
			}
		}

		input:enabled + .switch:active::before {
			scale: 1.75;
		}

		input:disabled + .switch {
			opacity: 0.4;
		}
	}
</style>
