import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import '@axium/tasks/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Tasks from './Tasks.svelte';
import '@axium/mobile/notifications';
import './reminders';
import './requests.svelte';
import { taskSync } from './sync';
import './widget';

sendInBackground(taskSync);
initApp('tasks', Tasks, { locales: { en } });
