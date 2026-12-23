import '@axium/kino/common';
import { init } from '@axium/mobile';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Home from './Home.svelte';

init(Home, { locales: { en } });
