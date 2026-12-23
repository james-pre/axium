export type Screen =
	/** A new conversation has no ID */
	{ kind: 'chat'; id: string | null } | { kind: 'memory'; id: string | null } | { kind: 'model'; id: string } | { kind: 'addModel' };

export const tabs = ['chats', 'memory', 'models', 'settings'] as const;

export type Tab = (typeof tabs)[number];

export const navigation = $state<{ tab: Tab; /** What covers the tab, topmost last */ screens: Screen[] }>({ tab: 'chats', screens: [] });

export function openScreen(screen: Screen): void {
	navigation.screens.push(screen);
}

export function closeScreen(): void {
	navigation.screens.pop();
}
