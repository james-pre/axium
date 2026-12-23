<script lang="ts">
	import { fetchAPI, text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { parseMailbox } from '@axium/email/client';
	import { Mailbox } from '@axium/email/common';

	let {
		value = $bindable(),
		id,
		userId,
		placeholder,
	}: {
		value: Mailbox[];
		id?: string;
		/** Whose earlier recipients are suggested */
		userId: string;
		placeholder?: string;
	} = $props();

	let input = $state('');
	let error = $state<string>();
	let suggestions = $state<Mailbox[]>([]);
	let active = $state(-1);
	/** How long after typing addresses are suggested */
	const suggestDelay = Temporal.Duration.from({ milliseconds: 150 });

	let timer: ReturnType<typeof setTimeout> | undefined;

	function add(mailbox: Mailbox) {
		error = undefined;
		input = '';
		suggestions = [];
		active = -1;
		if (!value.some(({ address }) => address.toLowerCase() == mailbox.address.toLowerCase())) value = [...value, mailbox];
	}

	/** Add what is typed, returning whether it could be added */
	export function commit(): boolean {
		for (const part of input.split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
			if (!part.trim()) continue;
			const parsed = Mailbox.safeParse(parseMailbox(part));
			if (!parsed.success) {
				error = text('AddressChips.invalid', { address: part.trim() });
				return false;
			}
			add(parsed.data);
		}
		input = '';
		return true;
	}

	async function suggest() {
		const query = input.trim();
		active = -1;
		if (!query) {
			suggestions = [];
			return;
		}
		const found = await fetchAPI('GET', 'users/:id/email/addresses', { query }, userId).catch(() => []);
		if (query != input.trim()) return;
		suggestions = found.filter(({ address }) => !value.some(mailbox => mailbox.address.toLowerCase() == address));
	}

	function oninput() {
		error = undefined;
		clearTimeout(timer);
		timer = setTimeout(suggest, suggestDelay.total('milliseconds'));
	}

	function onkeydown(event: KeyboardEvent) {
		if (suggestions.length && (event.key == 'ArrowDown' || event.key == 'ArrowUp')) {
			event.preventDefault();
			const step = event.key == 'ArrowDown' ? 1 : -1;
			active = (active + step + suggestions.length) % suggestions.length;
			return;
		}

		if (event.key == 'Escape' && suggestions.length) {
			event.preventDefault();
			suggestions = [];
			return;
		}

		if (event.key == 'Backspace' && !input && value.length) {
			value = value.slice(0, -1);
			return;
		}

		if (event.ctrlKey || event.metaKey || !['Enter', 'Tab', ',', ';'].includes(event.key)) return;
		if (event.key == 'Tab' && !input.trim()) return;

		event.preventDefault();
		if (active >= 0) add(suggestions[active]);
		else commit();
	}

	function onfocusout(event: FocusEvent & { currentTarget: HTMLElement }) {
		if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
		clearTimeout(timer);
		suggestions = [];
		commit();
	}
</script>

<div class="AddressChips" {onfocusout}>
	{#each value as mailbox (mailbox.address)}
		<span class="chip" title={mailbox.address}>
			<span class="name">{mailbox.name || mailbox.address}</span>
			<button
				type="button"
				class="reset"
				title={text('AddressChips.remove')}
				onclick={() => (value = value.filter(other => other != mailbox))}
			>
				<Icon i="xmark" --size="12px" />
			</button>
		</span>
	{/each}
	<div class="input">
		<input
			{id}
			type="text"
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			role="combobox"
			aria-expanded={!!suggestions.length}
			aria-invalid={!!error}
			bind:value={input}
			{oninput}
			{onkeydown}
			placeholder={value.length ? '' : placeholder}
		/>
		{#if suggestions.length}
			<div class="suggestions" role="listbox">
				{#each suggestions as mailbox, i (mailbox.address)}
					<button
						type="button"
						role="option"
						tabindex="-1"
						aria-selected={i == active}
						class={['reset', 'suggestion', i == active && 'active']}
						onmousedown={event => event.preventDefault()}
						onclick={() => add(mailbox)}
					>
						{#if mailbox.name}<span>{mailbox.name}</span>{/if}
						<span class={[mailbox.name && 'subtle']}>{mailbox.address}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
	{#if error}
		<span class="error">{error}</span>
	{/if}
</div>

<style>
	.AddressChips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25em;
		flex: 1;
		min-width: 0;
	}

	.input {
		position: relative;
		flex: 1;
		min-width: 8em;

		input {
			width: 100%;
			border: none;
			background: none;
			padding: 0.25em 0;
		}
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.5em;
		max-width: 100%;
		padding: 0.15em 0.6em;
		border-radius: 1em;
		border: var(--border-accent);
		background-color: var(--bg-alt);

		button {
			display: inline-flex;
		}
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.suggestions {
		position: absolute;
		top: 100%;
		left: 0;
		z-index: 5;
		min-width: 16em;
		max-width: 80vw;
		padding: 0.25em;
		border: var(--border-elevated);
		border-radius: 0.5em;
		background-color: var(--bg-menu);
	}

	.suggestion {
		display: flex;
		flex-direction: column;
		width: 100%;
		padding: 0.4em 0.75em;
		border-radius: 0.5em;
		text-align: left;

		&:hover,
		&.active {
			background-color: var(--bg-strong);
		}
	}

	span.error {
		width: 100%;
		font-size: 0.85em;
	}
</style>
