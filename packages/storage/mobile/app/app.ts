import { initApp } from '@axium/mobile';
import '@axium/storage/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Files from './Files.svelte';
import '@axium/mobile/notifications';
import './requests.svelte';

initApp('files', Files, { locales: { en } });
