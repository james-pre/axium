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

const handlers: (() => unknown)[] = [];

/**
 * Closes something when the user presses back while it is on top.
 * @returns a function to call once it is closed
 */
export function closeOnBack(close: () => unknown): () => void {
	handlers.push(close);
	return () => handlers.splice(handlers.lastIndexOf(close), 1);
}

/** Closes what is on top, returning whether there was anything. */
export function goBack(): boolean {
	const close = handlers.at(-1);
	close?.();
	return !!close;
}
