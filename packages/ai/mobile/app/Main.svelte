<script lang="ts">
	import type { AccountInfo } from '@axium/mobile/account';
	import AppHeader from '@axium/mobile/components/AppHeader';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import NavigationBar from '@axium/mobile/components/NavigationBar';
	import brain from '@axium/mobile/icons/brain';
	import gearComplex from '@axium/mobile/icons/gear-complex';
	import messages from '@axium/mobile/icons/messages';
	import microchip from '@axium/mobile/icons/microchip';
	import plus from '@axium/mobile/icons/plus';
	import { syncWhileOpen } from '@axium/mobile/sync';
	import { errorMessage, onBack } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { onDestroy } from 'svelte';
	import AddModel from './AddModel.svelte';
	import Chat from './Chat.svelte';
	import Chats from './Chats.svelte';
	import Memory from './Memory.svelte';
	import MemoryEditor from './MemoryEditor.svelte';
	import Model from './Model.svelte';
	import Models from './Models.svelte';
	import { closeScreen, goBack, navigation, openScreen, tabs } from './screens.svelte';
	import Settings from './Settings.svelte';
	import { loadSetup, openStore, store } from './store.svelte';
	import { conversationSync } from './sync';
	import TimerAlerts from './TimerAlerts.svelte';

	const { account }: { account: AccountInfo } = $props();

	const sync = conversationSync(account);

	const tabIcons = { chats: messages, memory: brain, models: microchip, settings: gearComplex };

	const tabLabels = {
		chats: () => text('ai.mobile.chats'),
		memory: () => text('ai.memory.title'),
		models: () => text('ai.models'),
		settings: () => text('ai.settings'),
	};

	let loading = $state(false),
		error = $state<string | null>(null);

	/** Brings everything up to date, keeping what is saved when that fails, such as offline. */
	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await Promise.all([sync.pull(), loadSetup()]);
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	onDestroy(syncWhileOpen(sync));
	onDestroy(openStore(account));
	onDestroy(
		onBack(() => {
			if (goBack()) return true;
			if (navigation.tab == 'chats') return false;
			navigation.tab = 'chats';
			return true;
		})
	);
	void load();
</script>

<gridLayout rows="*, auto">
	<gridLayout row="0" rows="auto, *">
		<AppHeader
			row="0"
			title={navigation.tab == 'chats' ? text('app_name.ai') : tabLabels[navigation.tab]()}
			{account}
			{sync}
			refresh={load}
		/>
		<gridLayout row="1">
			{#if navigation.tab == 'chats'}
				<Chats refreshing={loading} {error} onrefresh={load} />
				<FloatingButton icon={plus} accessibilityLabel={text('ai.new')} ontap={() => openScreen({ kind: 'chat', id: null })} />
			{:else if navigation.tab == 'memory'}
				<Memory userId={account.userId} />
			{:else if navigation.tab == 'models'}
				<Models />
			{:else}
				<Settings {account} />
			{/if}
		</gridLayout>
	</gridLayout>

	<NavigationBar
		row="1"
		destinations={tabs.map(id => ({ id, icon: tabIcons[id], label: tabLabels[id]() }))}
		selected={navigation.tab}
		onselect={id => (navigation.tab = id)}
	/>

	{#each navigation.screens as screen (screen)}
		{#if screen.kind == 'chat'}
			<Chat rowSpan="2" id={screen.id} onclose={closeScreen} />
		{:else if screen.kind == 'memory'}
			<MemoryEditor rowSpan="2" userId={account.userId} id={screen.id} onclose={closeScreen} />
		{:else if screen.kind == 'model'}
			<Model rowSpan="2" id={screen.id} onclose={closeScreen} />
		{:else if store.setup}
			<AddModel rowSpan="2" models={store.setup.models.models} onclose={closeScreen} />
		{/if}
	{/each}

	<TimerAlerts row="0" />
</gridLayout>
