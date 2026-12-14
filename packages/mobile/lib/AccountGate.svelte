<script lang="ts">
	import { MissingAuthenticatorError, SignInCancelledError, type AccountInfo } from '@axium/mobile/account';
	import { connect } from '@axium/mobile/api';
	import { text } from '@james-pre/locales';
	import type { Snippet } from 'svelte';

	const { appName, children }: { appName: string; children: Snippet<[AccountInfo]> } = $props();

	let info = $state<AccountInfo | null>(null),
		error = $state<Error | null>(null),
		busy = $state(false);

	async function signIn() {
		busy = true;
		error = null;
		try {
			info = await connect();
		} catch (thrown: any) {
			error = thrown;
		} finally {
			busy = false;
		}
	}

	void signIn();
</script>

{#if info}
	{@render children(info)}
{:else if busy}
	<stackLayout class="gate">
		<activityIndicator busy={true} />
		<label class="subtle" text={text('mobile.gate.signing_in')} horizontalAlignment="center" />
	</stackLayout>
{:else if error instanceof MissingAuthenticatorError}
	<stackLayout class="gate">
		<label class="title" text={text('mobile.gate.install_title')} textWrap={true} />
		<label text={text('mobile.gate.install_description', { app: appName })} textWrap={true} />
		<button text={text('mobile.gate.try_again')} ontap={signIn} />
	</stackLayout>
{:else}
	<stackLayout class="gate">
		<label class="title" text={text('mobile.gate.sign_in_title')} textWrap={true} />
		{#if error && !(error instanceof SignInCancelledError)}
			<label class="error" text={error.message} textWrap={true} />
		{/if}
		<button text={text('mobile.gate.sign_in')} ontap={signIn} />
	</stackLayout>
{/if}

<style>
	.gate {
		padding: 24;
		vertical-alignment: center;
	}

	.gate > * {
		margin-bottom: 16;
	}
</style>
