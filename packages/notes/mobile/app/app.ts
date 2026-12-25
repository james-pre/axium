import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import '@axium/notes/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Notes from './Notes.svelte';
import '@axium/mobile/notifications';
import './requests.svelte';
import { noteSync } from './sync';
import './widget';

sendInBackground(noteSync);
initApp('notes', Notes, { locales: { en } });
