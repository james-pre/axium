import { initApp } from '@axium/mobile';
import '@axium/notes/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Notes from './Notes.svelte';
import '@axium/mobile/notifications';

initApp('notes', Notes, { locales: { en } });
