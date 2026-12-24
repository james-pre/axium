<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import type { Session } from '@axium/core';
	import pen from '@axium/mobile/icons/pen';
	import logoutIcon from '@axium/mobile/icons/right-from-bracket';
	import { attempt, confirmAction, promptText, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { withElevation } from './passkey';
	import { removeAccount } from './session';

	const {
		userId,
		current,
		initial,
		readonly,
		onended,
	}: { userId: string; current: string; initial: Session[]; readonly: boolean; onended(): void } = $props();

	let sessions = $derived(initial);

	function sessionName(session: Session): string {
		return session.name || `${session.id.slice(0, 4)}...${session.id.slice(-4)}`;
	}

	async function rename(session: Session): Promise<void> {
		const name = await promptText(text('SessionList.rename_placeholder'), session.name ?? '');
		if (name === null) return;
		const updated = await fetchAPI('PATCH', 'users/:id/sessions', { id: session.id, name }, userId);
		sessions = sessions.map(other => (other.id == updated.id ? updated : other));
		toast(text('SessionList.toast_renamed'));
	}

	async function logout(session: Session): Promise<void> {
		if (!(await confirmAction(text('SessionList.logout_single'), text('generic.logout')))) return;
		await fetchAPI('DELETE', 'users/:id/sessions', { id: [session.id] }, userId);
		sessions = sessions.filter(other => other.id != session.id);
		if (session.id != current) return;
		removeAccount();
		onended();
	}

	function manage(session: Session): Promise<void> {
		return showMenu(
			{ header: sessionName(session) },
			{ icon: pen, text: text('generic.rename'), action: () => rename(session) },
			{ icon: logoutIcon, text: text('generic.logout'), danger: true, action: () => logout(session) }
		);
	}

	async function logoutAll(): Promise<void> {
		if (!(await confirmAction(text('SessionList.logout_all_question'), text('SessionList.logout_all_submit')))) return;
		await withElevation(userId, () => fetchAPI('DELETE', 'users/:id/sessions', { confirm_all: true }, userId));
		removeAccount();
		onended();
	}
</script>

<stackLayout class="card">
	{#each sessions as session (session.id)}
		<stackLayout class="session" ontap={() => !readonly && attempt(() => manage(session))}>
			<wrapLayout>
				<label text={sessionName(session)} textWrap marginRight={8} verticalAlignment="middle" />
				{#if session.id == current}
					<label class="chip current" text={text('SessionList.current')} marginRight={6} verticalAlignment="middle" />
				{/if}
				{#if session.elevated}
					<label class="chip elevated" text={text('SessionList.elevated')} verticalAlignment="middle" />
				{/if}
			</wrapLayout>
			<label class="subtle" text={text('SessionList.created', { date: session.created.toLocaleString() })} />
			<label class="subtle" text={text('SessionList.expires', { date: session.expires.toLocaleString() })} />
		</stackLayout>
	{/each}
	{#if !readonly}
		<button class="danger" text={text('SessionList.logout_all_trigger')} ontap={() => attempt(logoutAll)} />
	{/if}
</stackLayout>

<style>
	.session {
		padding: 8 0;
	}

	button {
		margin-top: 8;
	}
</style>
