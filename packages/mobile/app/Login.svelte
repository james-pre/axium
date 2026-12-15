<script lang="ts">
	import { SignInCancelledError } from '@axium/mobile/account';
	import type { NewSessionResponse } from '@axium/core/auth';
	import { text } from '@james-pre/locales';
	import { isDebugBuild } from './apps';
	import { PasskeyError, signInWithPasskey } from './passkey';
	import { checkServer } from './session';

	const {
		server,
		renewing,
		onsignedin,
	}: {
		server?: string;
		/** The account whose session is being renewed */
		renewing: string | null;
		onsignedin(origin: string, session: Pick<NewSessionResponse, 'token'>): Promise<void>;
	} = $props();

	let address = $state(server ? new URL(server).host : ''),
		checked = $state<{ origin: string; name: string } | null>(null),
		token = $state(''),
		busy = $state(false),
		error = $state<string | null>(null),
		detail = $state<string | null>(null);

	async function attempt(action: () => Promise<unknown>) {
		busy = true;
		error = null;
		detail = null;
		try {
			await action();
		} catch (thrown: any) {
			if (thrown instanceof SignInCancelledError) return;
			error = thrown?.message ?? String(thrown);
			if (thrown instanceof PasskeyError) detail = thrown.detail;
		} finally {
			busy = false;
		}
	}
</script>

<scrollView>
	<stackLayout class="login">
		<label class="title" text={text('mobile.login.title')} />
		{#if renewing}
			<label text={text('mobile.login.renewing', { account: renewing })} textWrap={true} />
		{/if}

		{#if !checked}
			<label class="subtle" text={text('mobile.login.server_address')} />
			<textField
				bind:text={address}
				hint={text('mobile.login.server_hint')}
				keyboardType="url"
				autocapitalizationType="none"
				autocorrect={false}
				returnKeyType="go"
				onreturnPress={() => attempt(async () => (checked = await checkServer(address)))}
			/>
			<button
				text={text('mobile.login.continue')}
				isEnabled={!busy}
				ontap={() => attempt(async () => (checked = await checkServer(address)))}
			/>
		{:else}
			<stackLayout class="card">
				<label text={checked.name} class="title" textWrap={true} />
				<label class="subtle" text={checked.origin} />
			</stackLayout>
			<button
				text={text('mobile.login.passkey')}
				isEnabled={!busy}
				ontap={() => attempt(async () => onsignedin(checked!.origin, await signInWithPasskey(checked!.origin)))}
			/>
			<button class="secondary" text={text('mobile.login.change_server')} isEnabled={!busy} ontap={() => (checked = null)} />

			{#if isDebugBuild()}
				<label class="heading" text={text('mobile.login.debug_token_heading')} />
				<textField
					bind:text={token}
					hint={text('mobile.login.debug_token_hint')}
					autocapitalizationType="none"
					autocorrect={false}
				/>
				<button
					class="secondary"
					text={text('mobile.login.debug_use_token')}
					isEnabled={!busy && !!token}
					ontap={() => attempt(() => onsignedin(checked!.origin, { token: token.trim() }))}
				/>
			{/if}
		{/if}

		{#if busy}
			<activityIndicator busy={true} />
		{/if}
		{#if error}
			<label class="error" text={error} textWrap={true} />
		{/if}
		{#if detail}
			<label class="subtle" text={detail} textWrap={true} />
		{/if}
	</stackLayout>
</scrollView>

<style>
	.login {
		padding: 24;
	}

	.login > * {
		margin-bottom: 12;
	}

	.login .card {
		margin: 0 0 12 0;
	}

	.login .heading {
		margin: 12 0 0 0;
	}
</style>
