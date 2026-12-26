import '@axium/ai/common';
import { initApp } from '@axium/mobile';
import { sendInBackground } from '@axium/mobile/backgroundSync';
import '@axium/mobile/notifications';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import Main from './Main.svelte';
import { conversationSync } from './sync';
import './timers.svelte';
import './widget';

sendInBackground(conversationSync);
initApp('ai', Main, { locales: { en } });
