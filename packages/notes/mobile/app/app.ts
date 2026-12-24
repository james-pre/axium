import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import '@axium/notes/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Notes from './Notes.svelte';
import '@axium/mobile/notifications';
import { noteSync } from './sync';

sendInBackground(noteSync);
initApp('notes', Notes, { locales: { en } });
