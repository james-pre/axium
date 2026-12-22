import { init } from '@axium/mobile';
import '@axium/mobile/notifications';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import './deviceSync.svelte';
import Home from './Home.svelte';
import './pager';
import './reminders.svelte';
import './screens.svelte';

init(Home, { locales: { en } });
