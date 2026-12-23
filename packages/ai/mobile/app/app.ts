import '@axium/ai/common';
import { init } from '@axium/mobile';
import '@axium/mobile/notifications';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Home from './Home.svelte';
import './timers.svelte';

init(Home, { locales: { en } });
