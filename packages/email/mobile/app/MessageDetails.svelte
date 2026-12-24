<script lang="ts">
	import { fetchAPI } from '@axium/client/requests';
	import { mailboxText, verificationSummary } from '@axium/email/client';
	import type { Email } from '@axium/email/common';
	import Sheet from '@axium/mobile/components/Sheet';
	import { attempt } from '@axium/mobile/ui';
	import { text } from '@james-pre/locales';
	import { Screen } from '@nativescript/core';

	const { email }: { email: Email } = $props();

	let headers = $state<string | null>();

	const { verification } = email;
	const mailboxes = (list: Email['to']) => list.map(mailboxText).join(', ');

	const details = [
		[text('email.quote.from'), mailboxText(email.from)],
		[text('ThreadMessage.reply_to'), mailboxes(email.replyTo)],
		[text('Composer.to'), mailboxes(email.to)],
		[text('Composer.cc'), mailboxes(email.cc)],
		[text('Composer.bcc'), mailboxes(email.bcc)],
		[text('ThreadMessage.delivered_to'), email.deliveredTo],
		[text('ThreadMessage.sent'), email.date.toLocaleString()],
		[text('ThreadMessage.received'), email.received.toLocaleString()],
		[text('ThreadMessage.sender_check'), verificationSummary(email)?.text],
		['SPF', verification?.spf && `${verification.spf.result} (${verification.spf.domain ?? ''})`],
		['DKIM', verification?.dkim.map(({ result, domain }) => `${result} (${domain ?? ''})`).join(', ')],
		['DMARC', verification?.dmarc],
	].filter(([, value]) => value) as [string, string][];

	async function showHeaders(): Promise<void> {
		({ headers } = await fetchAPI('GET', 'email/:id/headers', {}, email.id));
	}
</script>

<Sheet>
	<scrollView height={headers === undefined ? 'auto' : Screen.mainScreen.heightDIPs * 0.7}>
		<stackLayout class="MessageDetails">
			{#if headers !== undefined}
				<label class="headers" text={headers ?? text('ThreadMessage.no_headers')} textWrap />
			{:else}
				{#each details as [name, value]}
					<label class="subtle" text={name} />
					<label class="value" text={value} textWrap />
				{/each}
				{#if verification}
					<button
						class="secondary"
						text={text('ThreadMessage.show_headers')}
						horizontalAlignment="left"
						ontap={() => attempt(showHeaders)}
					/>
				{/if}
			{/if}
		</stackLayout>
	</scrollView>
</Sheet>

<style>
	.MessageDetails {
		padding: 0 12;
	}

	.value {
		margin-bottom: 10;
	}

	.headers {
		font-family: monospace;
		font-size: 12;
	}
</style>
