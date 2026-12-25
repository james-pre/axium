import { onIntent } from '@axium/mobile/intents';
import { takeShared, type SharedContent } from '@axium/mobile/sharing';

/** What another app shared, which waits for the user to choose a folder */
export const requested = $state<{ shared: SharedContent | null }>({ shared: null });

onIntent(intent => {
	requested.shared = takeShared(intent) ?? requested.shared;
});
