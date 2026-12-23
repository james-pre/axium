<script lang="ts">
	import { rolesServedBy } from '@axium/ai/client/models';
	import * as ai from '@axium/ai/common';
	import { fetchAPI } from '@axium/client/requests';
	import FloatingButton from '@axium/mobile/components/FloatingButton';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import check from '@axium/mobile/icons/check';
	import chevronUp from '@axium/mobile/icons/chevron-up';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import plus from '@axium/mobile/icons/plus';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, errorMessage, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Application } from '@nativescript/core';
	import { onDestroy } from 'svelte';
	import MemoryMeter from './MemoryMeter.svelte';
	import { modelActions } from './modelActions';
	import ModelStatus from './ModelStatus.svelte';
	import { openScreen } from './screens.svelte';
	import { loadModels, store } from './store.svelte';

	/** How often memory use and roles are updated */
	const refreshInterval = Temporal.Duration.from({ seconds: 5 });

	let loading = $state(false),
		error = $state<string | null>(null);

	const current = $derived(store.setup?.models);
	const models = $derived(current?.models ?? []);
	const isAdmin = $derived(!!store.setup?.isAdmin);

	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			await loadModels();
		} catch (thrown) {
			error = errorMessage(thrown);
		} finally {
			loading = false;
		}
	}

	async function saveRole(role: ai.Role, ids: string[]): Promise<void> {
		const roles = await fetchAPI('PATCH', 'ai/roles', { [role]: ids });
		if (store.setup) store.setup.models.roles = roles;
	}

	function nameOf(id: string): string {
		return models.find(model => model.id == id)?.name ?? id;
	}

	function roleMenu(role: ai.Role, index: number): Promise<void> | void {
		if (!isAdmin) return;
		const ids = current!.roles[role];
		return showMenu(
			{ header: nameOf(ids[index]) },
			index > 0 && {
				icon: chevronUp,
				text: text('ai.role.move_up'),
				action: () => saveRole(role, ids.with(index - 1, ids[index]).with(index, ids[index - 1])),
			},
			{ icon: trash, text: text('ai.role.remove'), action: () => saveRole(role, ids.toSpliced(index, 1)) }
		);
	}

	function addToRole(role: ai.Role, addable: ai.Model[]): Promise<void> {
		const ids = current!.roles[role];
		return showMenu(
			{ header: text('ai.role.add') },
			...addable.map(model => ({ text: model.name, action: () => saveRole(role, [...ids, model.id]) }))
		);
	}

	const interval = setInterval(() => {
		if (Application.android.foregroundActivity) loadModels().catch(() => {});
	}, refreshInterval.total('milliseconds'));
	onDestroy(() => clearInterval(interval));
	void load();
</script>

<gridLayout>
	{#if current}
		<pullToRefresh refreshing={loading} onrefresh={load}>
			<scrollView>
				<stackLayout class="Models">
					{#if error}
						<label class="error notice" text={error} textWrap />
					{:else if !current.running}
						<label class="error notice" text={text('ai.not_running')} textWrap />
					{/if}

					{#each models as model (model.id)}
						{const roles = $derived(rolesServedBy(model.id, models, current.roles))}
						<gridLayout columns="*, auto" class="card model">
							<stackLayout col="0" ontap={() => openScreen({ kind: 'model', id: model.id })}>
								<label class="name" text={model.name} textWrap />
								<label class="subtle id" text={model.id} />
								{#if roles.length}
									<wrapLayout class="roles">
										{#each roles as role (role)}
											<label class="role-chip" text={text(`ai.role.name.${role}`)} />
										{/each}
									</wrapLayout>
								{/if}
								<ModelStatus {model} marginTop={8} />
							</stackLayout>
							{#if isAdmin}
								<IconButton
									col="1"
									icon={ellipsis}
									label={text('mobile.more')}
									verticalAlignment="top"
									ontap={() => showMenu({ header: model.name }, ...modelActions(model, () => void load()))}
								/>
							{/if}
						</gridLayout>
					{:else}
						<label class="subtle list-message" text={text(isAdmin ? 'ai.no_models_admin' : 'ai.no_models')} textWrap />
					{/each}

					<label class="heading" text={text('ai.ram.title')} />
					<MemoryMeter memory={current.memory} {models} />

					<label class="heading" text={text('ai.role.title')} />
					<label class="subtle notice" text={text('ai.role.description')} textWrap />
					<stackLayout class="card">
						{#each ai.roles as role (role)}
							{const ids = $derived(current.roles[role])}
							{const serving = $derived(ai.resolveRole(models, current.roles, role))}
							{const addable = $derived(models.filter(model => !ids.includes(model.id) && ai.canServe(model, role)))}
							<gridLayout columns="*, auto" class="role">
								<stackLayout col="0">
									<label class="name" text={text(`ai.role.name.${role}`)} />
									<label class="subtle about" text={text(`ai.role.about.${role}`)} textWrap />
									{#each ids as id, index (id)}
										<gridLayout columns="auto, *" class="assigned" ontap={() => attempt(() => roleMenu(role, index))}>
											<label col="0" text="{index + 1}.  {nameOf(id)}" />
											{#if serving?.id == id}
												<Icon
													col="1"
													icon={check}
													size={13}
													class="accent"
													horizontalAlignment="left"
													verticalAlignment="middle"
													marginLeft={10}
													accessibilityLabel={text('ai.role.serving')}
												/>
											{/if}
										</gridLayout>
									{/each}
									{#if !serving}
										<label class="subtle fallback" text={text('ai.role.unavailable')} />
									{:else if !ids.includes(serving.id)}
										<label class="subtle fallback" text={text('ai.role.fallback', { name: serving.name })} textWrap />
									{/if}
								</stackLayout>
								{#if isAdmin && addable.length}
									<IconButton
										col="1"
										icon={plus}
										size={16}
										label={text('ai.role.add')}
										verticalAlignment="top"
										ontap={() => addToRole(role, addable)}
									/>
								{/if}
							</gridLayout>
						{/each}
					</stackLayout>
				</stackLayout>
			</scrollView>
		</pullToRefresh>
		{#if isAdmin}
			<FloatingButton icon={plus} accessibilityLabel={text('ai.add.title')} ontap={() => openScreen({ kind: 'addModel' })} />
		{/if}
	{:else if error}
		<stackLayout class="list-message" verticalAlignment="top">
			<label class="error" text={error} textWrap />
			<button class="secondary" text={text('mobile.gate.try_again')} horizontalAlignment="center" marginTop={16} ontap={load} />
		</stackLayout>
	{:else}
		<activityIndicator busy verticalAlignment="top" marginTop={32} />
	{/if}
</gridLayout>

<style>
	.Models {
		padding-bottom: 96;
	}

	.notice {
		margin: 4 16;
	}

	.model {
		padding: 14 4 14 16;
	}

	.name {
		font-weight: bold;
		color: var(--fg-strong);
	}

	.id {
		font-size: 13;
	}

	.roles {
		margin-top: 6;
	}

	.role-chip {
		margin: 0 6 4 0;
		padding: 2 10;
		border-radius: 10;
		font-size: 13;
		background-color: var(--bg-accent);
	}

	.role {
		margin-bottom: 16;
	}

	.about {
		font-size: 13;
	}

	.assigned {
		padding: 8 0 0 0;
	}

	.fallback {
		margin-top: 8;
	}
</style>
