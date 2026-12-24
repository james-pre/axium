<script lang="ts">
	import type { SyncStore } from '@axium/client/sync';
	import { format } from '@axium/contacts/client';
	import type { Contact, Init } from '@axium/contacts/common';
	import Icon from '@axium/mobile/components/Icon';
	import IconButton from '@axium/mobile/components/IconButton';
	import Overlay from '@axium/mobile/components/Overlay';
	import type { IconData } from '@axium/mobile/icons';
	import cakeCandles from '@axium/mobile/icons/cake-candles';
	import check from '@axium/mobile/icons/check';
	import copy from '@axium/mobile/icons/copy';
	import ellipsis from '@axium/mobile/icons/ellipsis-vertical';
	import linkSimple from '@axium/mobile/icons/link-simple';
	import pencil from '@axium/mobile/icons/pencil';
	import phone from '@axium/mobile/icons/phone';
	import buildings from '@axium/mobile/icons/regular/buildings';
	import calendarDay from '@axium/mobile/icons/regular/calendar-day';
	import camera from '@axium/mobile/icons/regular/camera';
	import circleNodes from '@axium/mobile/icons/regular/circle-nodes';
	import envelope from '@axium/mobile/icons/regular/envelope';
	import inputText from '@axium/mobile/icons/regular/input-text';
	import locationDot from '@axium/mobile/icons/regular/location-dot';
	import message from '@axium/mobile/icons/regular/message';
	import note from '@axium/mobile/icons/regular/note';
	import { attempt, copyText, openLink, showMenu } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { AccessibilityRole } from '@nativescript/core';
	import { changePicture, contactMenu, mapLink, reachActions } from './actions';
	import ContactPicture from './ContactPicture.svelte';
	import { dialedNumber, formatPhone } from './phoneNumbers';
	import { saveContact } from '@axium/contacts/client/sync';
	import { store } from './store.svelte';

	const {
		contact,
		sync,
		userId,
		onclose,
		onedit,
		onopen,
		...rest
	}: {
		contact: Contact;
		sync: SyncStore;
		userId: string;
		onclose(): void;
		onedit(): void;
		/** Runs when a related contact is tapped */
		onopen(id: string): void;
		[key: string]: unknown;
	} = $props();

	interface Detail {
		text: string;
		label?: string | null;
		isDefault?: boolean;
		open?(): unknown;
		/** Another way to use the detail, shown at the end of its row */
		other?: { icon: IconData; label: string; action(): unknown };
		/** Makes the detail the one that is used first */
		setDefault?(): unknown;
	}

	const reach = $derived(reachActions(contact));

	function defaultSetter(list: 'phones' | 'emails' | 'addresses', index: number): (() => Promise<unknown>) | undefined {
		if (contact[list].length < 2 || contact[list][index].isDefault) return;
		return () => {
			const items = contact[list].map((item, i) => ({ ...item, isDefault: i == index }));
			return saveContact(sync, userId, { ...contact, [list]: items } as Init & { id: string });
		};
	}

	const sections = $derived(
		[
			{ icon: buildings, details: [{ text: format.job(contact) }, { text: contact.department ?? '' }] },
			{
				icon: phone,
				details: contact.phones.map((item, i) => ({
					...item,
					text: formatPhone(item),
					open: () => openLink('tel:' + dialedNumber(item)),
					other: {
						icon: message,
						label: text('contacts.mobile.message'),
						action: () => openLink('smsto:' + dialedNumber(item)),
					},
					setDefault: defaultSetter('phones', i),
				})),
			},
			{
				icon: envelope,
				details: contact.emails.map((item, i) => ({
					...item,
					text: item.email,
					open: () => openLink('mailto:' + item.email),
					setDefault: defaultSetter('emails', i),
				})),
			},
			{
				icon: locationDot,
				details: contact.addresses.map((item, i) => ({
					...item,
					text: format.address(item),
					open: () => openLink(mapLink(item)),
					setDefault: defaultSetter('addresses', i),
				})),
			},
			{ icon: cakeCandles, details: [{ text: format.birthDate(contact) }] },
			{
				icon: circleNodes,
				details: contact.relationships.flatMap(({ to, label }) => {
					const related = store.contacts.find(other => other.id == to);
					return related ? { text: format.name(related), label, open: () => onopen(to) } : [];
				}),
			},
			{ icon: calendarDay, details: contact.dates.map(date => ({ text: format.date(date), label: date.label })) },
			{ icon: linkSimple, details: contact.urls.map(url => ({ text: url, open: () => openLink(url) })) },
			{ icon: inputText, details: contact.custom.map(({ value, label }) => ({ text: value, label })) },
			{ icon: note, details: [{ text: contact.notes ?? '' }] },
		]
			.map(({ icon, details }) => ({ icon, details: (details as Detail[]).filter(detail => detail.text) }))
			.filter(section => section.details.length)
	);

	function detailMenu(detail: Detail): Promise<void> {
		return showMenu(
			{ header: detail.text },
			{ icon: copy, text: text('mobile.forms.copy'), action: () => copyText(detail.text) },
			detail.setDefault && { icon: check, text: text('contacts.mobile.set_default'), action: detail.setDefault }
		);
	}
</script>

<Overlay {onclose} {...rest}>
	{#snippet actions()}
		<IconButton icon={pencil} label={text('contacts.edit')} ontap={onedit} />
		<IconButton icon={ellipsis} label={text('mobile.more')} ontap={() => contactMenu(contact, { sync, onedit, ondelete: onclose })} />
	{/snippet}

	<scrollView>
		<stackLayout class="ContactView">
			<gridLayout
				rows="auto"
				columns="auto"
				horizontalAlignment="center"
				ontap={() => !contact.linkedUserId && attempt(() => changePicture(sync, contact))}
			>
				<ContactPicture {contact} size={128} />
				{#if !contact.linkedUserId}
					<gridLayout class="camera" horizontalAlignment="right" verticalAlignment="bottom">
						<Icon icon={camera} size={18} horizontalAlignment="center" verticalAlignment="middle" />
					</gridLayout>
				{/if}
			</gridLayout>

			<label class="title name" text={format.name(contact) || text('contacts.mobile.unnamed')} textWrap />
			{#if contact.nickname && contact.nickname != format.name(contact)}
				<label class="subtle nickname" text={contact.nickname} textWrap />
			{/if}

			{#if reach.length}
				<stackLayout orientation="horizontal" horizontalAlignment="center" class="reach">
					{#each reach as action (action.id)}
						<stackLayout
							class="reach-action"
							ontap={() => attempt(action.action)}
							accessible
							accessibilityRole={AccessibilityRole.Button}
						>
							<gridLayout class="reach-icon">
								<Icon
									icon={action.icon!}
									size={22}
									class="accent"
									horizontalAlignment="center"
									verticalAlignment="middle"
								/>
							</gridLayout>
							<label class="subtle" text={action.text} horizontalAlignment="center" />
						</stackLayout>
					{/each}
				</stackLayout>
			{/if}

			<stackLayout class="details">
				{#each sections as section}
					{#each section.details as detail, i}
						<gridLayout rows="auto" columns="auto, *, auto" class={i ? 'detail' : 'detail first'}>
							<gridLayout
								col="0"
								colSpan="2"
								columns="52, *"
								ontap={() => detail.open && attempt(detail.open)}
								onlongPress={() => attempt(() => detailMenu(detail))}
							>
								{#if !i}
									<Icon
										col="0"
										icon={section.icon}
										size={18}
										horizontalAlignment="left"
										verticalAlignment="top"
										marginTop={2}
									/>
								{/if}
								<stackLayout col="1">
									<label text={detail.text} class={detail.open ? 'link' : ''} textWrap />
									{const caption = $derived(
										[detail.label, detail.isDefault && section.details.length > 1 && text('contact.default')]
											.filter(Boolean)
											.join(', ')
									)}
									{#if caption}
										<label class="subtle" text={caption} />
									{/if}
								</stackLayout>
							</gridLayout>
							{#if detail.other}
								<IconButton
									col="2"
									icon={detail.other.icon}
									label={detail.other.label}
									size={18}
									ontap={detail.other.action}
								/>
							{/if}
						</gridLayout>
					{/each}
				{/each}
			</stackLayout>
		</stackLayout>
	</scrollView>
</Overlay>

<style>
	.ContactView {
		padding: 8 0 32 0;
	}

	.camera {
		width: 40;
		height: 40;
		border-radius: 20;
		background-color: var(--bg-alt);
		border-width: 1;
		border-color: var(--border-accent-color);
	}

	.name {
		text-align: center;
		margin: 16 24 0 24;
	}

	.nickname {
		text-align: center;
		margin: 4 24 0 24;
	}

	.reach {
		margin-top: 20;
	}

	.reach-action {
		width: 84;
	}

	.reach-icon {
		width: 52;
		height: 52;
		border-radius: 26;
		background-color: var(--bg-alt);
		margin-bottom: 6;
	}

	.details {
		background-color: var(--bg-menu);
		border-radius: 16;
		margin: 24 16 0 16;
		padding: 8 16;
	}

	.detail {
		padding: 6 0;
	}

	.detail.first {
		padding-top: 12;
	}

	.link {
		color: var(--fg-accent);
	}
</style>
