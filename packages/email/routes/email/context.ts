import type { Author } from '@axium/email/client';
import type { EmailSettings } from '@axium/email/common';
import type { Composer } from '@axium/email/components';

/** Shared by the email layout with its pages */
export interface EmailApp {
	readonly user: Author;
	readonly settings: EmailSettings;
	/** The layout's Composer instance */
	composer(): ReturnType<typeof Composer> | undefined;
	/** The address of a page with the opened mailbox, such as a folder */
	link(path: string, search?: string): string;
	/** Search the opened folder, or stop searching it if `value` is empty */
	search(value: string): void;
	focusSearch(): void;
	toggleSidebar(): void;
	updateSettings(changes: Partial<EmailSettings>): Promise<void>;
	refreshCounts(): Promise<void>;
}

export const emailApp = Symbol('email-app');
