<script lang="ts">
	import type { SecretInfo } from '@axium/core';
	import { formContext, type FormContext, type FormSchema } from '@axium/client/forms';
	import * as locales from '@james-pre/locales';
	import { setContext } from 'svelte';
	import ZodSection from './ZodSection.svelte';

	interface Props {
		rootValue: any;
		schema: FormSchema;
		/** May return a promise, which secret fields wait on to report errors */
		updateValue(value: any): unknown;
		localeInfo?: locales.ZodInfo;
		/** Whether fields are ordered by key instead of by the schema */
		sort?: boolean;
		/** Information about secret fields, keyed by path */
		secrets?: Record<string, SecretInfo>;
		readonly?: boolean;
	}

	let { rootValue = $bindable(), schema, updateValue, localeInfo = locales.zod.get(schema), sort, secrets, readonly }: Props = $props();

	let revision = $state(0);

	setContext<FormContext>(formContext, {
		get rootValue() {
			return rootValue;
		},
		get revision() {
			return revision;
		},
		get secrets() {
			return secrets;
		},
		update() {
			revision++;
			return updateValue(rootValue);
		},
	});
</script>

<ZodSection {schema} path="" {localeInfo} {sort} {readonly} />
