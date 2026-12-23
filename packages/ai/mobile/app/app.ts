import '@axium/ai/common';
import { initApp } from '@axium/mobile';
import '@axium/mobile/notifications';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Main from './Main.svelte';
import './timers.svelte';

initApp('ai', Main, { locales: { en } });
