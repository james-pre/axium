import { finishIntent, newAction, onIntent } from '@axium/mobile/intents';
import { takeShared, type SharedContent } from '@axium/mobile/sharing';

/** What a new conversation starts with */
export interface ChatStart {
	shared?: SharedContent;
	/** Whether to start talking right away */
	voice?: boolean;
}

export type Screen =
	/** A new conversation has no ID */
	| { kind: 'chat'; id: string | null; initial?: ChatStart }
	| { kind: 'memory'; id: string | null }
	| { kind: 'model'; id: string }
	| { kind: 'addModel' };

export const tabs = ['chats', 'memory', 'models', 'settings'] as const;

export type Tab = (typeof tabs)[number];

export const navigation = $state<{ tab: Tab; /** What covers the tab, topmost last */ screens: Screen[] }>({ tab: 'chats', screens: [] });

export function openScreen(screen: Screen): void {
	navigation.screens.push(screen);
}

export function closeScreen(): void {
	navigation.screens.pop();
}

/** Shows a screen in place of what is open. */
function show(screen: Screen): void {
	navigation.screens.splice(0, navigation.screens.length, screen);
}

onIntent(intent => {
	const shared = takeShared(intent);
	if (shared) return show({ kind: 'chat', id: null, initial: { shared } });

	const id = /^\/ai\/([\da-f-]{36})$/.exec(intent.getData()?.getPath() ?? '')?.[1];
	const isNew = intent.getAction() == newAction;
	if (!isNew && !id) return;

	show(isNew ? { kind: 'chat', id: null, initial: { voice: intent.getBooleanExtra('voice', false) } } : { kind: 'chat', id: id! });
	finishIntent(intent);
});
