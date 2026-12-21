<script lang="ts" generics="App extends string">
	import * as preferences from '@axium/client/preferences';
	import { appPreferences, type AppPreferences } from '@axium/core';
	import { attempt, errorMessage } from '@axium/mobile/ui';
	import ZodForm from './ZodForm.svelte';

	const {
		userId,
		appId,
		onsave,
		...rest
	}: {
		userId: string;
		appId: App;
		/** Runs with the preferences as the server saved them */
		onsave?(saved: AppPreferences<App>): void;
		[key: string]: unknown;
	} = $props();

	let current = $state<AppPreferences<App> | null>(null),
		error = $state<string | null>(null);

	preferences
		.get(userId, appId)
		.then(saved => (current = { ...saved }))
		.catch(thrown => (error = errorMessage(thrown)));

	/** Changes are saved in order, so a slower earlier save never overwrites a later one. */
	let saving = Promise.resolve();

	function save(value: AppPreferences<App>): void {
		saving = saving.then(() =>
			attempt(async () => {
				const saved = await preferences.set(userId, appId, { ...value });
				onsave?.(saved);
			})
		);
	}
</script>

<stackLayout class="AppPreferences" {...rest}>
	{#if current}
		<ZodForm schema={appPreferences.get(appId)!} bind:rootValue={current} updateValue={save} />
	{:else if error}
		<label class="error" text={error} textWrap />
	{:else}
		<activityIndicator busy horizontalAlignment="left" />
	{/if}
</stackLayout>
