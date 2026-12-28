<script lang="ts">
	import { goto } from '$app/navigation';
	import { origin, text } from '@axium/client';
	import { FormDialog, Icon, Popover } from '@axium/client/components';
	import type { IconName } from '@axium/client/icons';
	import { syncedObjects } from '@axium/client/reactive';
	import { toast, toastStatus } from '@axium/client/toast';
	import { uploadImage } from '@axium/client/web';
	import { toVCard } from '@axium/contacts';
	import { format } from '@axium/contacts/client';
	import { deleteContact } from '@axium/contacts/client/sync';
	import { ContactPicture, Field } from '@axium/contacts/components';
	import { download } from 'utilium/dom';

	const { data } = $props();

	const contacts = syncedObjects(data.sync, 'contacts');
	const contact = $derived(contacts.current.find(contact => contact.id == data.contact.id) ?? data.contact);

	let hasDefaultPicture = $state(false);

	async function updatePicture() {
		try {
			await uploadImage('/raw/contacts/pfp/' + contact.id);
			await toast('success', text('contacts.image.toast_updated'));
		} catch (e) {
			await toast('error', e);
		}
	}

	const contactFileName = $derived(contact.emails.find(e => e.isDefault)?.email || format.name(contact).replaceAll(' ', '_'));
</script>

<svelte:head>
	<title>{text('contacts.named_title', { name: format.name(contact) })}</title>
</svelte:head>

<div class="contact-actions">
	<a href="/contacts">
		<button class="icon-text">
			<Icon i="arrow-left" />
			<span>{text('contacts.back')}</span>
		</button>
	</a>

	<span class="mobile-hide"></span>

	<a class="mobile-hide" href="/contacts/{contact.id}/edit">
		<button class="icon-text">
			<Icon i="pencil" />
			<span>{text('contacts.edit')}</span>
		</button>
	</a>

	<button class="icon-text mobile-hide" onclick={() => download(contactFileName + '.vcard', toVCard(contact))}>
		<Icon i="file-export" />
		<span>{text('contacts.export')}</span>
	</button>

	<button class="icon-text mobile-hide" command="show-modal" commandfor="delete-contact">
		<Icon i="trash" />
		<span>{text('contacts.delete')}</span>
	</button>
</div>

{#snippet part(i: IconName, value: string | false | 0 | null | undefined)}
	{#if value}
		<Icon {i} />
		<span>{value}</span>
	{/if}
{/snippet}

<div class="contact-header">
	<div class="contact-image-container">
		<ContactPicture {contact} --size="150px" bind:isDefault={hasDefaultPicture} />
		{#if hasDefaultPicture}
			<Icon i="regular/camera" class="contact-image-menu-toggle" onclick={updatePicture} />
		{:else}
			<Popover>
				{#snippet toggle()}
					<Icon i="regular/camera" class="contact-image-menu-toggle" />
				{/snippet}

				<div class="menu-item" onclick={updatePicture}>
					<Icon i="upload" />
					<span>{text('contacts.image.update')}</span>
				</div>

				<div
					class="menu-item"
					onclick={() =>
						toastStatus(
							fetch(`${origin}/raw/contacts/pfp/${contact.id}`, { method: 'DELETE' }),
							text('contacts.image.toast_removed')
						)}
				>
					<Icon i="trash" />
					<span>{text('contacts.image.remove')}</span>
				</div>
			</Popover>
		{/if}
	</div>
	<span class="contact-name-title">{format.name(contact)}</span>
</div>

<div class="contact">
	{@render part('regular/buildings', format.job(contact))}

	{#if contact.emails.length}
		<Icon i="regular/envelope" />
		<div class="section">
			{#each contact.emails as { email, label, isDefault }}
				<Field text={email} link="mailto:{email}" {label} {isDefault} />
			{/each}
		</div>
	{/if}

	{#if contact.phones.length}
		<Icon i="phone" />
		<div class="section">
			{#each contact.phones as phone}
				<Field text={format.phone(phone)} link={format.phoneLink(phone)} label={phone.label} isDefault={phone.isDefault} />
			{/each}
		</div>
	{/if}

	{#if contact.addresses.length}
		<Icon i="regular/location-dot" />
		<div class="section">
			{#each contact.addresses as addr}
				<Field text={format.address(addr)} label={addr.label} isDefault={addr.isDefault} />
			{/each}
		</div>
	{/if}

	{@render part('cake-candles', format.birthDate(contact))}

	{#if contact.relationships.length}
		<Icon i="regular/circle-nodes" />
		<div class="section">
			{#each contact.relationships as { to, label }}
				{const other = $derived(contacts.current.find(contact => contact.id == to))}
				{#if other}
					<Field text={format.name(other)} {label} link="/contacts/{other.id}" />
				{/if}
			{/each}
		</div>
	{/if}

	{#if contact.dates.length}
		<Icon i="regular/calendar-day" />
		<div class="section">
			{#each contact.dates as date}
				<Field text={format.date(date)} label={date.label} />
			{/each}
		</div>
	{/if}

	{#if contact.urls.length}
		<Icon i="link-simple" />
		<div class="section">
			{#each contact.urls as url}
				<Field text={url} link={url} />
			{/each}
		</div>
	{/if}

	{#if contact.custom.length}
		<Icon i="regular/input-text" />
		<div class="section">
			{#each contact.custom as custom}
				<Field text={custom.value} label={custom.label} />
			{/each}
		</div>
	{/if}

	{@render part('regular/note', contact.notes)}
</div>

<div class="contact-actions mobile-only">
	<a href="/contacts/{contact.id}/edit">
		<button class="icon-text">
			<Icon i="pencil" />
			<span>{text('contacts.edit')}</span>
		</button>
	</a>

	<button class="icon-text" onclick={() => download(contactFileName + '.vcard', toVCard(contact))}>
		<Icon i="file-export" />
		<span>{text('contacts.export')}</span>
	</button>

	<button class="icon-text danger" command="show-modal" commandfor="delete-contact">
		<Icon i="trash" />
		<span>{text('contacts.delete')}</span>
	</button>
</div>

<FormDialog
	id="delete-contact"
	submitDanger
	submitText={text('generic.delete')}
	submit={async () => {
		await deleteContact(data.sync, contact.id);
		await goto('/contacts');
	}}
>
	<p>
		<span>{text('contacts.delete_confirm')}</span>
		<br />
		<strong>{text('generic.action_irreversible')}</strong>
	</p>
</FormDialog>

<style>
	.contact-image-container {
		width: 150px;
		height: 150px;
	}

	:global(.contact-image-menu-toggle) {
		float: right;
		position: relative;
		top: -24px;

		&:hover {
			cursor: pointer;
		}
	}

	.contact-name-title {
		margin-left: 2em;
		font-size: 2em;

		@media (width < 700px) {
			margin-left: 0;
			margin-top: 0.5em;
		}
	}

	.contact-header,
	.contact,
	.contact-actions {
		padding: 2em;
		margin: 1em;
		width: calc(700px - 2em);

		@media (width < 700px) {
			width: calc(100% - 2em);
		}
	}

	.contact-header,
	.contact-actions:not(.mobile-only) {
		display: flex;
		gap: 1em;
		align-items: center;
		flex-wrap: wrap;
	}

	.contact-actions.mobile-only {
		background-color: var(--bg-menu);
		border-radius: 1em;
		flex-direction: column;

		@media (width < 700px) {
			display: flex;
		}

		> :not(:first-child) {
			border-top: var(--border-alt);
		}

		button {
			background-color: var(--bg-menu);
			border: none;
			display: flex;
			justify-content: flex-start;
			width: 100%;
			border-radius: 0;
			padding: 1em;
		}
	}

	.contact-header {
		@media (width < 700px) {
			flex-direction: column;
			text-align: center;
		}
	}

	.contact-actions a {
		flex: 0 0 auto;
	}

	.contact-actions > span {
		flex: 1 1 auto;
	}

	.contact {
		display: grid;
		grid-template-columns: 1em minmax(0, 1fr);
		gap: 1em;
		border-radius: 1em;
		background-color: var(--bg-menu);

		:global(.ZodInput) {
			display: flex;
			flex-direction: column;
			gap: 1em;
		}

		:global(& > .Icon) {
			margin: 0.25em 0;
		}
	}

	.section {
		display: flex;
		flex-direction: column;
		gap: 0.25em;
	}
</style>
