import '@axium/contacts/common';
import { init } from '@axium/mobile';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import './deviceSync.svelte';
import Home from './Home.svelte';
import './screens.svelte';

init(Home, { locales: { en } });
