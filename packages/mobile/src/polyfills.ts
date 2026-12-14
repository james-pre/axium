/** Fills in the globals NativeScript's runtime lacks; each app's `app/polyfills.ts` imports this before anything else. */
import './intl';
import 'temporal-polyfill/global';
