<script lang="ts">
	import { includesAddress, parseMailboxes, suggestAddresses } from '@axium/email/client';
	import type { Mailbox } from '@axium/email/common';
	import Icon from '@axium/mobile/components/Icon';
	import xmark from '@axium/mobile/icons/xmark';
	import { errorMessage, focusField } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole, type EventData } from '@nativescript/core';
	import type { Snippet } from 'svelte';
	import { store } from './store.svelte';

	let {
		value,
		label,
		focused = false,
		suggestions = $bindable([]),
		onchange,
		children,
	}: {
		value: Mailbox[];
		label: string;
		/** Whether to open the keyboard for this field */
		focused?: boolean;
		/** Addresses that match what is typed */
		suggestions?: Mailbox[];
		onchange(value: Mailbox[]): void;
		/** Shown at the end */
		children?: Snippet;
	} = $props();

	let input = $state(''),
		error = $state<string | null>(null);

	/** Adds addresses instead of what is typed. */
	export function add(...mailboxes: Mailbox[]): void {
		const added = mailboxes.filter(({ address }) => !includesAddress(value, address));
		if (added.length) onchange([...value, ...added]);
		input = '';
		error = null;
		suggestions = [];
	}

	/** Adds what is typed, returning whether it could be added. */
	export function commit(): boolean {
		if (!input.trim()) return true;
		try {
			add(...parseMailboxes(input));
			return true;
		} catch (thrown) {
			error = errorMessage(thrown);
			return false;
		}
	}

	function type(typed: string): void {
		if (typed == input) return;
		input = typed;
		error = null;
		if (/[,;\n]$/.test(typed)) {
			commit();
			return;
		}
		const query = typed.trim();
		suggestions = query ? suggestAddresses(store.mailbox.emails, query).filter(({ address }) => !includesAddress(value, address)) : [];
	}

	function remove(mailbox: Mailbox): void {
		onchange(value.filter(other => other != mailbox));
	}

	/** Removes the last address when deleting from an empty field. */
	function setup(event: EventData): void {
		if (focused) focusField(event);
		const { KeyEvent } = android.view;
		((event.object as { android?: android.widget.EditText }).android as android.widget.EditText).setOnKeyListener(
			new android.view.View.OnKeyListener({
				onKey(_view, key, pressed) {
					if (key != KeyEvent.KEYCODE_DEL || pressed.getAction() != KeyEvent.ACTION_DOWN || input || !value.length) return false;
					remove(value.at(-1)!);
					return true;
				},
			})
		);
	}
</script>

<stackLayout class="AddressField">
	<gridLayout columns="auto, *, auto">
		<label col="0" class="subtle field-label" text={label} verticalAlignment="top" />
		<stackLayout col="1">
			{#if value.length}
				<wrapLayout class="chips">
					{#each value as mailbox (mailbox.address)}
						<gridLayout
							columns="auto, auto"
							class="address"
							accessible
							accessibilityRole={AccessibilityRole.Button}
							accessibilityLabel="{text('AddressChips.remove')} {mailbox.address}"
							ontap={() => remove(mailbox)}
						>
							<label
								col="0"
								class="address-name"
								text={mailbox.name || mailbox.address}
								maxLines={1}
								verticalAlignment="middle"
							/>
							<Icon col="1" icon={xmark} size={11} verticalAlignment="middle" marginLeft={8} />
						</gridLayout>
					{/each}
				</wrapLayout>
			{/if}
			<textField
				class="plain input"
				text={input}
				keyboardType="email"
				autocorrect={false}
				autocapitalizationType="none"
				returnKeyType="next"
				ontextChange={event => type(event.value ?? '')}
				onreturnPress={commit}
				onblur={commit}
				onloaded={setup}
			/>
		</stackLayout>
		<stackLayout col="2" orientation="horizontal" verticalAlignment="top">{@render children?.()}</stackLayout>
	</gridLayout>
	{#if error}<label class="error address-error" text={error} textWrap />{/if}
</stackLayout>

<style>
	.AddressField {
		padding: 0 20;
		border-bottom-width: 1;
		border-bottom-color: var(--border-alt-color);
	}

	.field-label {
		width: 56;
		padding: 12 0;
	}

	.chips {
		padding-top: 6;
	}

	.address {
		margin: 2 6 2 0;
		padding: 5 10;
		border-radius: 14;
		background-color: var(--bg-accent);
	}

	.address-name {
		max-width: 220;
		font-size: 15;
	}

	.input {
		padding: 10 0;
	}

	.address-error {
		font-size: 14;
		padding-bottom: 8;
	}
</style>
