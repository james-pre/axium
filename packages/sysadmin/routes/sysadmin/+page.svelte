<script lang="ts">
	import { text } from '@axium/client';
	import { Icon } from '@axium/client/components';
	import { SystemInitDialog, SystemList, UserInitDialog, UserList } from '@axium/sysadmin/components';

	const { data } = $props();

	let systems = $state(data.systems);
	let users = $state(data.users);
</script>

<svelte:head>
	<title>{text('sysadmin.page_title')}</title>
</svelte:head>

<div class="sysadmin-main">
	<section>
		<div class="section-header">
			<h2>{text('sysadmin.systems')}</h2>
			<a class="subtle" href="/sysadmin/systems">{text('sysadmin.view_all')}</a>
			<button class="icon-text" command="show-modal" commandfor="system-init">
				<Icon i="plus" />
				<span>{text('sysadmin.new_system')}</span>
			</button>
		</div>

		<SystemList bind:systems empty={text('sysadmin.no_systems')} />
	</section>

	<section>
		<div class="section-header">
			<h2>{text('sysadmin.system_users')}</h2>
			<button class="icon-text" command="show-modal" commandfor="system-user-init">
				<Icon i="plus" />
				<span>{text('sysadmin.new_system_user')}</span>
			</button>
		</div>

		<UserList bind:users />
	</section>
</div>

<SystemInitDialog userId={data.session.userId} created={system => systems.push(system)} />
<UserInitDialog userId={data.session.userId} created={user => users.push(user)} />

<style>
	.sysadmin-main {
		padding: 2em;
		display: flex;
		flex-direction: column;
		gap: 2em;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: 1em;
	}

	.section-header {
		display: flex;
		align-items: center;
		gap: 1em;

		h2 {
			margin: 0;
		}

		button {
			margin-left: auto;
		}
	}

	@media (width < 700px) {
		.sysadmin-main {
			padding: 1em;
			padding-bottom: 5em;
		}
	}
</style>
