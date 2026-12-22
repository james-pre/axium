<!--
	@component
	Shows who has access to an item, and lets people who manage it change that.
-->

<script lang="ts">
	import { addToACL, removeFromACL, updateACL } from '@axium/client/access';
	import { userInfo } from '@axium/client/user';
	import {
		checkAndMatchACL,
		getTarget,
		isImplied,
		permissionNames,
		presetOf,
		resolvePermissions,
		type AccessControl,
		type AccessControlConfig,
		type AccessControllable,
		type AccessTarget,
		type UserPublic,
	} from '@axium/core';
	import type { IconData } from '@axium/mobile/icons';
	import at from '@axium/mobile/icons/at';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import globe from '@axium/mobile/icons/globe';
	import hashtag from '@axium/mobile/icons/hashtag';
	import trash from '@axium/mobile/icons/trash';
	import { attempt, confirmAction, showMenu, toast } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import Discovery from './Discovery.svelte';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';
	import Overlay from './Overlay.svelte';
	import UserPicture from './UserPicture.svelte';

	const {
		item,
		itemType,
		config,
		user,
		onchange,
		onclose,
		...rest
	}: {
		item: AccessControllable & { acl: AccessControl[] };
		itemType: string;
		/** The plugin's access control configuration for `itemType` */
		config: AccessControlConfig;
		user: Pick<UserPublic, 'id' | 'roles' | 'tags'>;
		/** Runs after access changes */
		onchange(acl: AccessControl[]): unknown;
		onclose(): void;
		[key: string]: unknown;
	} = $props();

	const editable = $derived(item.userId == user.id || !checkAndMatchACL(item.acl, user, { manage: true }).size);

	const presets = Object.keys(config.presets ?? {});

	/** The access being customized, with its new permissions */
	let customizing = $state<{ control: AccessControl; permissions: Record<string, boolean> } | null>(null);

	function permissionText(name: string): string {
		return text(`permission.${itemType}.${name}` as any, { $default: name });
	}

	function presetText(name: string): string {
		return text(`preset.${itemType}.${name}` as any, { $default: name });
	}

	function summary(control: AccessControl): string {
		const preset = presetOf(config, control);
		if (preset) return presetText(preset);
		const granted = permissionNames(config, control).filter(name => control[name]);
		return granted.map(permissionText).join(', ') || text('AccessControlDialog.no_access');
	}

	function described(control: AccessControl): { label: string; icon: IconData } {
		if (control.role) return { label: control.role, icon: at };
		if (control.tag) return { label: control.tag, icon: hashtag };
		return { label: text('AccessControlDialog.public_target'), icon: globe };
	}

	async function add(target: AccessTarget, user?: UserPublic): Promise<void> {
		const control = await addToACL(itemType, item.id, target);
		await onchange([...item.acl, { ...control, user } as AccessControl]);
	}

	async function update(control: AccessControl, permissions: Record<string, boolean>): Promise<void> {
		const target = getTarget(control);
		const updated = await updateACL(itemType, item.id, target, permissions);
		await onchange(item.acl.map(other => (getTarget(other) == target ? { ...other, ...updated } : other)));
	}

	async function remove(control: AccessControl): Promise<void> {
		const target = getTarget(control);
		const isSelf = control.userId == user.id;
		if (isSelf && !(await confirmAction(text('AccessControlDialog.remove_self_confirm'), text('AccessControlDialog.remove')))) return;
		await removeFromACL(itemType, item.id, target);
		await onchange(item.acl.filter(other => getTarget(other) != target));
		toast(text('AccessControlDialog.toast_removed'));
		if (isSelf) onclose();
	}

	function openMenu(control: AccessControl, name: string): Promise<void> {
		const current = presetOf(config, control);
		return showMenu(
			{ header: name },
			...presets.map(preset => ({
				text: presetText(preset),
				selected: preset == current,
				action: () =>
					update(
						control,
						Object.fromEntries(permissionNames(config, control).map(name => [name, config.presets[preset].includes(name)]))
					),
			})),
			!config.force_presets && {
				text: text('AccessControlDialog.customize'),
				selected: !current,
				action: () => {
					const permissions = Object.fromEntries(permissionNames(config, control).map(name => [name, !!control[name]]));
					customizing = { control, permissions };
				},
			},
			{ icon: trash, text: text('AccessControlDialog.remove'), danger: true, action: () => remove(control) }
		);
	}

	async function saveCustom(): Promise<void> {
		if (!customizing) return;
		await update(customizing.control, $state.snapshot(customizing.permissions));
		customizing = null;
	}
</script>

{#snippet person(name: string, id: string, detail: string)}
	<UserPicture col="0" user={{ id, name }} size={40} verticalAlignment="middle" marginRight={16} />
	<stackLayout col="1" verticalAlignment="middle">
		<label text={name} />
		<label class="subtle" text={detail} textWrap />
	</stackLayout>
{/snippet}

<Overlay title={text('AccessControlDialog.title')} {onclose} {...rest}>
	<scrollView>
		<stackLayout class="Sharing">
			{#if editable}
				<Discovery
					margin="0 20 8 20"
					placeholder={text('AccessControlDialog.placeholder')}
					exclude={[item.userId, ...item.acl.map(getTarget)]}
					others={role => [{ target: '@' + role, label: role, icon: at }]}
					onselect={(target, user) => add(target as AccessTarget, user)}
				/>
			{/if}

			<gridLayout rows="auto" columns="auto, *" class="entry">
				{#await userInfo(item.userId) then owner}
					{@render person(owner.name, owner.id, text('AccessControlDialog.owner'))}
				{:catch}
					<label col="1" class="subtle" text={text('AccessControlDialog.owner')} />
				{/await}
			</gridLayout>

			{#each item.acl as control (getTarget(control))}
				{const { label, icon } = $derived(described(control))}
				<gridLayout rows="auto" columns="auto, *, auto" class="entry">
					{#if control.userId}
						{@render person(control.user?.name ?? text('generic.unknown'), control.userId, summary(control))}
					{:else}
						<gridLayout col="0" class="target" verticalAlignment="middle">
							<Icon {icon} size={18} horizontalAlignment="center" verticalAlignment="middle" />
						</gridLayout>
						<stackLayout col="1" verticalAlignment="middle">
							<label text={label} />
							<label class="subtle" text={summary(control)} textWrap />
						</stackLayout>
					{/if}
					{#if editable}
						<IconButton
							col="2"
							icon={ellipsis}
							label={text('mobile.more')}
							ontap={() => openMenu(control, control.userId ? (control.user?.name ?? '') : label)}
						/>
					{/if}
				</gridLayout>

				{#if customizing && getTarget(customizing.control) == getTarget(control)}
					{const { permissions } = $derived(customizing)}
					<stackLayout class="card">
						{#each Object.keys(permissions) as name}
							{const implied = $derived(isImplied(config, permissions, name))}
							<gridLayout rows="auto" columns="*, auto" opacity={implied ? 0.5 : 1}>
								<label col="0" text={permissionText(name)} verticalAlignment="middle" />
								<switch
									col="1"
									checked={permissions[name]}
									isEnabled={!implied}
									oncheckedChange={event =>
										event.value != permissions[name] &&
										Object.assign(permissions, resolvePermissions(config, { [name]: event.value }))}
								/>
							</gridLayout>
						{/each}
						<gridLayout rows="auto" columns="*, auto, auto" class="custom-actions">
							<button col="1" class="secondary" text={text('generic.cancel')} ontap={() => (customizing = null)} />
							<button col="2" text={text('AccessControlDialog.save')} ontap={() => attempt(saveCustom)} />
						</gridLayout>
					</stackLayout>
				{/if}
			{/each}

			{#if editable && !item.acl.some(control => getTarget(control) === null)}
				<gridLayout rows="auto" columns="auto, *" class="entry" ontap={() => attempt(() => add(null))}>
					<gridLayout col="0" class="target">
						<Icon icon={globe} size={18} class="accent" horizontalAlignment="center" verticalAlignment="middle" />
					</gridLayout>
					<label col="1" class="add-public" text={text('AccessControlDialog.add_public')} verticalAlignment="middle" />
				</gridLayout>
			{/if}
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.Sharing {
		padding: 8 0 48 0;
	}

	.entry {
		padding: 10 8 10 20;
	}

	.target {
		width: 40;
		height: 40;
		border-radius: 20;
		background-color: var(--bg-alt);
		margin-right: 16;
	}

	.add-public {
		color: var(--fg-accent);
	}

	.custom-actions {
		margin-top: 12;
	}

	.custom-actions > Button {
		margin-left: 8;
		padding: 8 16;
	}
</style>
