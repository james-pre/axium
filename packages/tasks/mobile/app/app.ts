import { init } from '@axium/mobile';
import '@axium/tasks/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Home from './Home.svelte';
import '@axium/mobile/notifications';
import './reminders';

init(Home, { locales: { en } });
