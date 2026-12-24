<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import type { User } from '@axium/core';
	import { Preferences } from '@axium/core/preferences';
	import Icon from '@axium/mobile/components/Icon';
	import UserPicture from '@axium/mobile/components/UserPicture';
	import cloudSlash from '@axium/mobile/icons/regular/cloud-slash';
	import copy from '@axium/mobile/icons/copy';
	import pen from '@axium/mobile/icons/pen';
	import trash from '@axium/mobile/icons/trash';
	import upload from '@axium/mobile/icons/upload';
	import type { IconData } from '@axium/mobile/icons';
	import { pickPhoto } from '@axium/mobile/photo';
	import { removePicture, uploadPicture, userPicture } from '@axium/mobile/pictures';
	import ZodForm from '@axium/mobile/components/ZodForm';
	import { attempt, confirmAction, errorMessage, promptText, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Utils } from '@nativescript/core';
	import Apps from './Apps.svelte';
	import Notifications from './Notifications.svelte';
	import Passkeys from './Passkeys.svelte';
	import { withElevation } from './passkey';
	import Recovery from './Recovery.svelte';
	import {
		rememberedDetails,
		rememberedSession,
		rememberSession,
		removeAccount,
		signOut,
		syncAccount,
		type AccountDetails,
	} from './session';
	import Sessions from './Sessions.svelte';

	const { onended, onexpired }: { onended(): void; onexpired(): void } = $props();

	const remembered = rememberedSession();

	let user = $state<User | null>(remembered?.user ?? null),
		sessionId = $state(remembered?.id),
		details = $state.raw<AccountDetails | null>(remembered && rememberedDetails()),
		error = $state<string | null>(null),
		offline = $state(false),
		/** Whether what is shown was only remembered, so it can't be changed */
		readonly = $state(true),
		refreshing = $state(false),
		pictureVersion = $state(0);

	async function load(): Promise<void> {
		error = null;
		try {
			const session = await fetchAPI('POST', 'session', { timezone: Temporal.Now.timeZoneId() });
			const [passkeys, sessions, auth, features] = await Promise.all([
				fetchAPI('GET', 'users/:id/passkeys', {}, session.userId),
				fetchAPI('GET', 'users/:id/sessions', {}, session.userId),
				fetchAPI('OPTIONS', 'users/:id/auth', {}, session.userId),
				fetchAPI('GET', 'users/:id/features', {}, session.userId),
			]);
			user = session.user;
			sessionId = session.id;
			details = { passkeys, sessions, auth };
			offline = readonly = false;
			rememberSession(session, details);
			await syncAccount(session.user, features);
		} catch (thrown: any) {
			if (thrown?.status == 401) return onexpired();

			if (user) offline = readonly = true;
			else error = errorMessage(thrown);
		}
	}

	void load();

	async function refresh(): Promise<void> {
		refreshing = true;
		await load();
		refreshing = false;
	}

	async function update(changes: Partial<User>, message?: string): Promise<void> {
		user = await fetchAPI('PATCH', 'users/:id', changes, user!.id);
		await syncAccount(user);
		if (message) toast(message);
	}

	async function editName(): Promise<void> {
		const name = await promptText(text('page.account.edit_name'), user!.name, undefined, { autocapitalizationType: 'words' });
		if (name && name != user!.name) await update({ name });
	}

	async function editUsername(): Promise<void> {
		const username = await promptText(text('page.account.edit_username'), user!.username, undefined, {
			autocapitalizationType: 'none',
			autocorrect: false,
		});
		if (username && username != user!.username) await update({ username }, text('page.account.toast_username_updated'));
	}

	function copyId(): void {
		Utils.copyToClipboard(user!.id);
		toast(text('mobile.copied'));
	}

	async function uploadNewPicture(): Promise<void> {
		const photo = await pickPhoto();
		if (!photo) return;
		await uploadPicture(userPicture(user!.id), photo);
		toast(text('page.account.pfp.toast_updated'));
		pictureVersion++;
	}

	async function removeCurrentPicture(): Promise<void> {
		await removePicture(userPicture(user!.id));
		toast(text('page.account.pfp.toast_removed'));
		pictureVersion++;
	}

	function changePicture(): Promise<void> {
		return showMenu(
			{ header: text('mobile.account.picture') },
			{ icon: upload, text: text('page.account.pfp.update'), action: uploadNewPicture },
			{ icon: trash, text: text('page.account.pfp.remove'), danger: true, action: removeCurrentPicture }
		);
	}

	async function onSignOut(): Promise<void> {
		if (offline && !(await confirmAction(text('mobile.account.sign_out_offline'), text('mobile.home.sign_out')))) return;
		await signOut();
		onended();
	}

	async function deleteAccount(): Promise<void> {
		const message = `${text('page.account.delete_account_confirm')}\n${text('generic.action_irreversible')}`;
		if (!(await confirmAction(message, text('page.account.delete_account')))) return;
		await withElevation(user!.id, () => fetchAPI('DELETE', 'users/:id', {}, user!.id));
		removeAccount();
		onended();
	}
</script>

{#snippet item(label: string, value: string, icon: IconData, ontap: (() => unknown) | null)}
	<gridLayout rows="auto, auto" columns="*, auto" class="item" ontap={() => ontap && attempt(ontap)}>
		<label row="0" col="0" class="subtle" text={label} />
		<label row="1" col="0" text={value} textWrap />
		{#if ontap}
			<Icon row="0" rowSpan="2" col="1" {icon} size={16} verticalAlignment="middle" />
		{/if}
	</gridLayout>
{/snippet}

{#if error}
	<stackLayout class="message">
		<label class="error" text={error} textWrap />
		<button text={text('mobile.gate.try_again')} ontap={load} />
	</stackLayout>
{:else if !user}
	<activityIndicator busy marginTop={48} />
{:else}
	<pullToRefresh {refreshing} onrefresh={refresh}>
		<scrollView>
			<stackLayout class="account">
				{#if offline}
					<gridLayout columns="auto, *" class="offline" ontap={load}>
						<Icon col="0" icon={cloudSlash} size={20} class="subtle" verticalAlignment="middle" />
						<label col="1" class="subtle" text={text('mobile.account.offline')} textWrap />
					</gridLayout>
				{/if}

				<stackLayout class="profile" ontap={() => !readonly && attempt(changePicture)}>
					<UserPicture {user} size={96} version={pictureVersion} horizontalAlignment="center" />
					<label class="title greeting" text={text('page.account.greeting', { name: user.name })} textWrap />
				</stackLayout>

				<label class="heading" text={text('page.account.personal_info')} />
				<stackLayout class="card">
					{@render item(text('generic.user_display_name'), user.name, pen, readonly ? null : editName)}
					{@render item(text('generic.username'), user.username, pen, readonly ? null : editUsername)}
					{@render item(text('page.account.user_id'), user.id, copy, copyId)}
				</stackLayout>

				<label class="heading" text={text('page.account.preferences')} />
				<stackLayout class="card">
					<ZodForm
						bind:rootValue={user.preferences}
						schema={Preferences}
						sort
						{readonly}
						updateValue={(preferences: Preferences) => attempt(() => update({ preferences }))}
					/>
				</stackLayout>

				<label class="heading" text={text('mobile.push.heading')} />
				<Notifications />

				{#if details}
					<label class="heading" text={text('page.account.passkeys.title')} />
					<Passkeys userId={user.id} initial={details.passkeys} {readonly} />

					{#if details.auth.recovery.enabled && (details.auth.recovery.email || user.email)}
						<label class="heading" text={text('generic.recovery')} />
						<Recovery bind:user recovery={details.auth.recovery} {readonly} />
					{/if}

					<label class="heading" text={text('page.account.sessions')} />
					<Sessions userId={user.id} current={sessionId!} initial={details.sessions} {readonly} {onended} />
				{/if}

				<label class="heading" text={text('mobile.home.apps')} />
				<Apps debug={user.preferences.debug} />

				<button class="danger" text={text('mobile.home.sign_out')} ontap={() => attempt(onSignOut)} />
				{#if !readonly}
					<button class="danger" text={text('page.account.delete_account')} ontap={() => attempt(deleteAccount)} />
				{/if}
			</stackLayout>
		</scrollView>
	</pullToRefresh>
{/if}

<style>
	.account {
		padding-bottom: 24;
	}

	.account > button {
		margin: 12 16 0 16;
	}

	.profile {
		padding: 24 16 8 16;
	}

	.offline {
		margin: 16 16 0 16;
	}

	.offline > label {
		margin-left: 12;
	}

	.greeting {
		text-align: center;
		margin-top: 12;
	}

	.item {
		padding: 8 0;
	}

	.message {
		padding: 24;
	}
</style>
