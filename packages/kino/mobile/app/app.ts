import '@axium/kino/common';
import { initApp } from '@axium/mobile';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Kino from './Kino.svelte';

initApp('kino', Kino, { locales: { en } });
