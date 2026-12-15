import * as z from 'zod';

export const PushNotification = z.object({
	title: z.string().nonempty(),
	body: z.string().optional(),
	/** Opened when the notification is clicked */
	url: z.string().optional(),
	/** Notifications with the same tag replace each other */
	tag: z.string().optional(),
	icon: z.string().optional(),
	/** When the event the notification is about happens, in milliseconds since the epoch */
	timestamp: z.number().optional(),
});
export interface PushNotification extends z.infer<typeof PushNotification> {}

/** The JSON form of a browser `PushSubscription` */
export const PushSubscriptionInit = z.object({
	endpoint: z.httpUrl(),
	expirationTime: z.number().nullish(),
	keys: z.object({ p256dh: z.base64url(), auth: z.base64url() }),
});
export interface PushSubscriptionInit extends z.infer<typeof PushSubscriptionInit> {}

export const PushRegistrationInit = z.object({
	/** The application messages are for, such as an Android package name */
	application: z.string().nonempty().max(256),
});
export interface PushRegistrationInit extends z.infer<typeof PushRegistrationInit> {}

/** A Web Push endpoint provided by this server, whose messages are relayed to the session that registered it */
export const PushRegistration = z.object({
	id: z.base64url(),
	application: z.string(),
	endpoint: z.httpUrl(),
	createdAt: z.coerce.date(),
});
export interface PushRegistration extends z.infer<typeof PushRegistration> {}

export const PushMessage = z.object({
	id: z.uuid(),
	registrationId: z.base64url(),
	/** The encrypted message body */
	data: z.base64url(),
});
export interface PushMessage extends z.infer<typeof PushMessage> {}
