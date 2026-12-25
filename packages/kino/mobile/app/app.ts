import '@axium/kino/common';
import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import { accountChangeQueue } from '@axium/mobile/sync';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Kino from './Kino.svelte';
import './widget';

sendInBackground(accountChangeQueue);
initApp('kino', Kino, { locales: { en } });
