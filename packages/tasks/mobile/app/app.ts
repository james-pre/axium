import { initApp } from '@axium/mobile';
import '@axium/tasks/common';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Tasks from './Tasks.svelte';
import '@axium/mobile/notifications';
import './reminders';

initApp('tasks', Tasks, { locales: { en } });
