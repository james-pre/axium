<!--
	@component
	Finds users as text is typed, along with other things the text could mean.
-->

<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import type { UserPublic } from '@axium/core';
	import type { IconData } from '@axium/mobile/icons';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import Icon from './Icon.svelte';
	import UserPicture from './UserPicture.svelte';

	const {
		placeholder,
		others,
		exclude = [],
		onselect,
		...rest
	}: {
		placeholder: string;
		/** What else can be picked for some text, such as a role */
		others?(search: string): { target: string; label: string; icon: IconData }[];
		/** Targets to leave out */
		exclude?: (string | null)[];
		/** Runs with a user or the target of one of the `others` */
		onselect(target: string, user?: UserPublic): unknown;
		[key: string]: unknown;
	} = $props();

	/** How long to wait for more typing before searching, in milliseconds */
	const searchDelay = 250;

	let search = $state(''),
		users = $state<UserPublic[]>([]),
		searched = $state('');

	const query = $derived(search.trim());
	const shownUsers = $derived(query ? users.filter(user => !exclude.includes(user.id)) : []);
	const shownOthers = $derived(query ? (others?.(query) ?? []).filter(({ target }) => !exclude.includes(target)) : []);

	async function find(value: string): Promise<void> {
		// discovery can be turned off on the server, which leaves only the other options
		const found = await fetchAPI('POST', 'users/discover', value).catch(() => []);
		if (value != query) return;
		users = found;
		searched = value;
	}

	$effect(() => {
		const value = query;
		if (!value) return;
		const timeout = setTimeout(() => void find(value), searchDelay);
		return () => clearTimeout(timeout);
	});

	function select(target: string, user?: UserPublic): Promise<void> {
		search = '';
		users = [];
		return attempt(() => onselect(target, user));
	}
</script>

<stackLayout class="Discovery" {...rest}>
	<textField bind:text={search} hint={placeholder} autocorrect={false} autocapitalizationType="none" returnKeyType="search" />
	{#if query}
		<stackLayout class="results">
			{#each shownUsers as user (user.id)}
				<gridLayout rows="auto" columns="auto, *" class="result" ontap={() => select(user.id, user)}>
					<UserPicture col="0" {user} size={32} verticalAlignment="middle" marginRight={12} />
					<label col="1" text={user.name} verticalAlignment="middle" />
				</gridLayout>
			{/each}
			{#each shownOthers as other (other.target)}
				<gridLayout rows="auto" columns="auto, *" class="result" ontap={() => select(other.target)}>
					<gridLayout col="0" width={32} height={32} marginRight={12}>
						<Icon icon={other.icon} size={18} horizontalAlignment="center" verticalAlignment="middle" />
					</gridLayout>
					<label col="1" text={other.label} verticalAlignment="middle" />
				</gridLayout>
			{/each}
			{#if searched == query && !shownUsers.length && !shownOthers.length}
				<label class="subtle result" text={text('Discovery.no_results')} />
			{/if}
		</stackLayout>
	{/if}
</stackLayout>

<style>
	.results {
		background-color: var(--bg-menu);
		border-radius: 12;
		margin-top: 4;
		padding: 4;
	}

	.result {
		padding: 8 12;
	}
</style>
