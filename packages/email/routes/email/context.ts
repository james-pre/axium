import type { Author } from '@axium/email/client';
import type { EmailSettings } from '@axium/email/common';
import type { Composer } from '@axium/email/components';

/** Shared by the email layout with its pages */
export interface EmailApp {
	readonly user: Author;
	readonly settings: EmailSettings;
	/** The layout's Composer instance */
	composer(): ReturnType<typeof Composer> | undefined;
	toggleSidebar(): void;
	updateSettings(changes: Partial<EmailSettings>): Promise<void>;
	refreshCounts(): Promise<void>;
}

export const emailApp = Symbol('email-app');

/** The start of the folder in the address of pages that list messages with a label */
export const labelPrefix = 'label:';
