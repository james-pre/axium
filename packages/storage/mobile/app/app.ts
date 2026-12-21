import { init } from '@axium/mobile';
import '@axium/storage/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Home from './Home.svelte';
import '@axium/mobile/notifications';

init(Home, { locales: { en } });
