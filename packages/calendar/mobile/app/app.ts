import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import '@axium/mobile/notifications';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import './deviceSync.svelte';
import Calendar from './Calendar.svelte';
import './pager';
import './reminders.svelte';
import './screens.svelte';
import { calendarSync } from './sync';
import './widget';

sendInBackground(calendarSync);
initApp('calendar', Calendar, { locales: { en } });
