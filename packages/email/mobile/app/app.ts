import '@axium/email/common';
import { initApp } from '@axium/mobile';
import { pullInBackground, sendInBackground } from '@axium/mobile/backgroundSync';
import { onNotification } from '@axium/mobile/notifications';
import * as locales from '@james-pre/locales';
import richText from '../../../rich-text/locales/en.json' with { type: 'json' };
import type {} from '../../../rich-text/src/.locale';
import en from '../../locales/en.json' with { type: 'json' };
import type {} from '../../src/.locale';
import { keepMessages } from './contents';
import Email from './Email.svelte';
import './screens.svelte';
import { emailSync } from './sync';
import './widget';

locales.extend('en', richText);
sendInBackground(emailSync, account => keepMessages(account, emailSync(account)));
onNotification(pullInBackground);
initApp('email', Email, { locales: { en } });
