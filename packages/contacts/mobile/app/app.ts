import '@axium/contacts/common';
import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import './deviceSync.svelte';
import Contacts from './Contacts.svelte';
import './screens.svelte';
import { contactSync } from './sync';

sendInBackground(contactSync);
initApp('contacts', Contacts, { locales: { en } });
