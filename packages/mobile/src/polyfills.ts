/** Fills in the globals NativeScript's runtime lacks; the shared Vite config loads this before anything else. */
import './console';
import './intl';
import 'temporal-polyfill/global';
import 'web-streams-polyfill/polyfill';
