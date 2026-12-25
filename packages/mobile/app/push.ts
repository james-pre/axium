import { fetchAPI } from '@axium/client/requests';
import type { PushMessage, PushNotification, PushRegistration } from '@axium/core/notifications';
import { accountManager, accountType, currentAccount, tokenType, userDataKeys } from '@axium/mobile/account';
import { text } from '@james-pre/locales';
import {
	createChannel,
	notificationAction,
	notificationManager,
	pendingActivity,
	requestNotificationPermission,
	showNotification,
	smallIcon,
} from '@axium/mobile/notifications';
import { ApplicationSettings, Utils } from '@nativescript/core';
import { useAccount } from './session';

const settingKeys = {
	enabled: 'push.enabled',
	self: 'push.self',
	connectors: 'push.connectors',
} as const;

const channels = {
	connection: 'push.connection',
} as const;

/** Only apps signed like this one can receive notifications for their plugin */
export const notifyPermission = 'app.axium.permission.NOTIFY';

const serviceNotificationId = 1;

/** Package name prefix for Axium's plugin apps, which open notifications for their plugin's pages */
const pluginPackagePrefix = 'app.axium.';

/** This app's own Web Push subscription, which receives Axium's notifications */
interface SelfRegistration {
	id: string;
	endpoint: string;
	privateKey: string;
	publicKey: string;
	auth: string;
}

/** An app that registered through UnifiedPush */
export interface Connector {
	id: string;
	application: string;
	endpoint: string;
}

export type PushStatus = 'off' | 'connecting' | 'connected' | 'signed_out' | 'unsupported';

let status: PushStatus = isEnabled() ? 'connecting' : 'off';
const statusListeners = new Set<(status: PushStatus) => void>();

export function pushStatus(): PushStatus {
	return status;
}

/** Calls `listener` whenever the push status changes. */
export function onPushStatus(listener: (status: PushStatus) => void): () => void {
	statusListeners.add(listener);
	return () => statusListeners.delete(listener);
}

function setStatus(value: PushStatus): void {
	status = value;
	for (const listener of statusListeners) listener(value);
	if (stream) updateServiceNotification();
}

function context(): android.content.Context {
	return Utils.android.getApplicationContext();
}

export function isEnabled(): boolean {
	return ApplicationSettings.getBoolean(settingKeys.enabled, false);
}

function readSetting<T>(key: string): T | null {
	const value = ApplicationSettings.getString(key, '');
	return value ? (JSON.parse(value) as T) : null;
}

function writeSetting(key: string, value: object | null): void {
	if (value) ApplicationSettings.setString(key, JSON.stringify(value));
	else ApplicationSettings.remove(key);
}

export function connectors(): Record<string, Connector> {
	return readSetting<Record<string, Connector>>(settingKeys.connectors) ?? {};
}

function setConnectors(value: Record<string, Connector>): void {
	writeSetting(settingKeys.connectors, value);
}

function server(): string {
	const account = currentAccount();
	if (!account) throw new Error(text('mobile.account.missing'));
	return accountManager().getUserData(account, userDataKeys.server);
}

function serverHost(): string {
	return new URL(server()).host;
}

function createChannels(): void {
	const connection = new android.app.NotificationChannel(
		channels.connection,
		text('mobile.push.channel_connection'),
		android.app.NotificationManager.IMPORTANCE_MIN
	);
	connection.setShowBadge(false);
	notificationManager().createNotificationChannel(connection);
	createChannel();
}

/** The app for a plugin's pages, if it is installed and can show the plugin's notifications */
function pluginApp(target: URL): string | null {
	if (target.origin != new URL(server()).origin) return null;
	const plugin = target.pathname.split('/')[1];
	if (!plugin) return null;

	const application = pluginPackagePrefix + plugin;
	const manager = context().getPackageManager();
	const receivers = manager.queryBroadcastReceivers(new android.content.Intent(notificationAction).setPackage(application), 0);
	if (receivers.isEmpty()) return null;

	const granted =
		android.os.Build.VERSION.SDK_INT < 33 ||
		manager.checkPermission(android.Manifest.permission.POST_NOTIFICATIONS, application) ==
			android.content.pm.PackageManager.PERMISSION_GRANTED;
	return granted ? application : null;
}

/** Lets the plugin's app show a notification when it can, so it opens there and replaces the app's own reminders. */
function deliverNotification(notification: PushNotification, messageId: string): void {
	const target = new URL(notification.url ?? '/', server());
	const application = pluginApp(target);

	if (application) {
		const intent = new android.content.Intent(notificationAction).setPackage(application);
		intent.putExtra('notification', JSON.stringify(notification));
		intent.putExtra('id', messageId);
		context().sendBroadcast(intent, notifyPermission);
		return;
	}

	showNotification(
		notification,
		messageId,
		new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(target.href))
	);
}

function serviceNotification(): android.app.Notification {
	const launch = context().getPackageManager().getLaunchIntentForPackage(context().getPackageName())!;

	return new android.app.Notification.Builder(context(), channels.connection)
		.setSmallIcon(smallIcon())
		.setContentTitle(text(`mobile.push.status.${status}`))
		.setContentText(serverHost())
		.setOngoing(true)
		.setShowWhen(false)
		.setContentIntent(pendingActivity('service', launch))
		.build();
}

function updateServiceNotification(): void {
	notificationManager().notify(serviceNotificationId, serviceNotification());
}

function keys(): app.axium.push.WebPush | null {
	const self = readSetting<SelfRegistration>(settingKeys.self);
	if (!self) return null;
	return app.axium.push.WebPush.restore(self.privateKey, self.publicKey, self.auth);
}

/** Registers this app's own endpoint and subscribes it to the user's notifications. */
async function subscribe(): Promise<void> {
	if (readSetting<SelfRegistration>(settingKeys.self)) return;

	const registration = await fetchAPI('PUT', 'session/push/registrations', { application: context().getPackageName() });
	const generated = app.axium.push.WebPush.generate();
	const self: SelfRegistration = {
		id: registration.id,
		endpoint: registration.endpoint,
		privateKey: generated.privateKey(),
		publicKey: generated.publicKey(),
		auth: generated.auth(),
	};

	await fetchAPI('PUT', 'session/push', { endpoint: self.endpoint, keys: { p256dh: self.publicKey, auth: self.auth } });
	writeSetting(settingKeys.self, self);
}

const componentNames = ['app.axium.UnifiedPushReceiver', 'app.axium.UnifiedPushLinkActivity'];

/** UnifiedPush apps can only find this distributor while it can deliver messages. */
function setDistributorEnabled(enabled: boolean): void {
	const manager = context().getPackageManager();
	for (const name of componentNames) {
		manager.setComponentEnabledSetting(
			new android.content.ComponentName(context(), name),
			enabled
				? android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED
				: android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
			android.content.pm.PackageManager.DONT_KILL_APP
		);
	}
}

function serviceIntent(): android.content.Intent {
	return new android.content.Intent().setClassName(context(), 'app.axium.PushService');
}

export function startService(): void {
	context().startForegroundService(serviceIntent());
}

export function isBatteryOptimized(): boolean {
	const power = context().getSystemService(android.os.PowerManager.class) as android.os.PowerManager;
	return !power.isIgnoringBatteryOptimizations(context().getPackageName());
}

/** Asks Android to let the connection stay open while the device is idle. */
export function requestBatteryExemption(activity: android.app.Activity): void {
	if (!isBatteryOptimized()) return;
	const intent = new android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
	intent.setData(android.net.Uri.parse('package:' + context().getPackageName()));
	activity.startActivity(intent);
}

/** Turns on push notifications for this device, asking for the permissions they need. */
export async function enablePush(activity: android.app.Activity): Promise<void> {
	if (!useAccount()) throw new Error(text('mobile.account.missing'));

	if (!(await requestNotificationPermission(activity))) throw new Error(text('mobile.push.permission_denied'));

	createChannels();
	await subscribe();

	ApplicationSettings.setBoolean(settingKeys.enabled, true);
	setDistributorEnabled(true);
	startService();
	requestBatteryExemption(activity);
}

function sendToConnector(application: string, action: string, extras: Record<string, string>): android.content.Intent {
	const intent = new android.content.Intent('org.unifiedpush.android.connector.' + action);
	intent.setPackage(application);
	for (const [key, value] of Object.entries(extras)) intent.putExtra(key, value);
	return intent;
}

/** Tells UnifiedPush apps their registrations are gone and forgets them. */
function dropConnectors(): void {
	for (const [token, connector] of Object.entries(connectors())) {
		context().sendBroadcast(sendToConnector(connector.application, 'UNREGISTERED', { token }));
	}
	setConnectors({});
}

/** Stops the connection and forgets this device's registrations, which the server deletes with the session. */
export function resetPush(): void {
	stopService();
	dropConnectors();
	writeSetting(settingKeys.self, null);
	setDistributorEnabled(false);
	setStatus(isEnabled() ? 'signed_out' : 'off');
}

/** Turns off push notifications for this device. */
export async function disablePush(): Promise<void> {
	ApplicationSettings.setBoolean(settingKeys.enabled, false);

	if (useAccount()) {
		const self = readSetting<SelfRegistration>(settingKeys.self);
		const registrations = [self, ...Object.values(connectors())].filter(registration => !!registration);
		await Promise.all(
			registrations.map(({ id }) =>
				fetchAPI('DELETE', 'session/push/registrations/:id', undefined, id).catch(error =>
					console.warn('Could not remove push registration:', error)
				)
			)
		);
	}

	resetPush();
}

/** Picks up push notifications again after signing in, if they were on. */
export async function resumePush(): Promise<void> {
	if (!isEnabled()) return;
	createChannels();
	await subscribe();
	setDistributorEnabled(true);
	startService();
}

/** Registers a UnifiedPush app, reusing its registration if it already has one. */
export async function registerConnector(token: string, application: string): Promise<Connector> {
	const existing = connectors()[token];
	if (existing?.application == application) return existing;

	if (!useAccount()) throw new Error(text('mobile.account.missing'));
	const registration: PushRegistration = await fetchAPI('PUT', 'session/push/registrations', { application });
	const connector: Connector = { id: registration.id, application, endpoint: registration.endpoint };

	setConnectors({ ...connectors(), [token]: connector });
	return connector;
}

export async function unregisterConnector(token: string): Promise<Connector | undefined> {
	const { [token]: connector, ...rest } = connectors();
	if (!connector) return;

	setConnectors(rest);
	if (useAccount()) await fetchAPI('DELETE', 'session/push/registrations/:id', undefined, connector.id).catch(() => {});
	return connector;
}

/** Lets a UnifiedPush app run in the foreground briefly, so it can handle a message. */
function raiseToForeground(application: string): void {
	const intent = new android.content.Intent('org.unifiedpush.android.connector.RAISE_TO_FOREGROUND').setPackage(application);
	const connection = new android.content.ServiceConnection({
		onServiceConnected() {},
		onServiceDisconnected() {},
		onBindingDied() {},
		onNullBinding() {},
	});

	try {
		if (!context().bindService(intent, connection, android.content.Context.BIND_AUTO_CREATE)) return;
	} catch {
		return;
	}

	setTimeout(() => context().unbindService(connection), 5000);
}

function forward(connector: Connector, token: string, message: PushMessage): void {
	const intent = sendToConnector(connector.application, 'MESSAGE', { token, id: message.id });
	intent.putExtra('bytesMessage', app.axium.push.WebPush.decode(message.data));
	raiseToForeground(connector.application);
	context().sendBroadcast(intent);
}

const recentMessages = new Set<string>();
const recentLimit = 256;
let pendingAcknowledgements: string[] = [];
let acknowledgeTimer: ReturnType<typeof setTimeout> | undefined;

function acknowledge(id: string): void {
	pendingAcknowledgements.push(id);
	acknowledgeTimer ??= setTimeout(() => {
		const ids = pendingAcknowledgements;
		pendingAcknowledgements = [];
		acknowledgeTimer = undefined;
		if (!useAccount()) return;
		fetchAPI('DELETE', 'session/push/messages', { ids }).catch(error => console.warn('Could not acknowledge push messages:', error));
	}, 1000);
}

function handleMessage(line: string): void {
	const message = JSON.parse(line) as PushMessage;
	if (recentMessages.has(message.id)) return acknowledge(message.id);

	recentMessages.add(message.id);
	if (recentMessages.size > recentLimit) recentMessages.delete(recentMessages.values().next().value!);

	const self = readSetting<SelfRegistration>(settingKeys.self);
	if (message.registrationId == self?.id) {
		deliverNotification(JSON.parse(keys()!.decrypt(message.data)) as PushNotification, message.id);
		return acknowledge(message.id);
	}

	const entry = Object.entries(connectors()).find(([, connector]) => connector.id == message.registrationId);
	if (entry) forward(entry[1], entry[0], message);
	acknowledge(message.id);
}

let stream: app.axium.push.RelayStream | null = null;

function stopService(): void {
	stream?.stop();
	stream = null;
	context().stopService(serviceIntent());
}

function handleError(statusCode: number, message: string): void {
	console.warn('Push connection:', statusCode || '', message);

	if (statusCode == 401) {
		const account = currentAccount();
		const token = account && accountManager().peekAuthToken(account, tokenType);
		if (token) accountManager().invalidateAuthToken(accountType, token);
		resetPush();
		return;
	}

	if (statusCode == 404) {
		stopService();
		setStatus('unsupported');
		return;
	}

	setStatus('connecting');
}

function openStream(): void {
	const account = currentAccount();
	const token = account && accountManager().peekAuthToken(account, tokenType);
	if (!token || !readSetting<SelfRegistration>(settingKeys.self)) {
		resetPush();
		return;
	}

	stream = new app.axium.push.RelayStream(
		context(),
		new URL('/raw/push', server()).href,
		token,
		new app.axium.push.RelayStream.Listener({
			onOpen: () => setStatus('connected'),
			onMessage(line) {
				try {
					handleMessage(line);
				} catch (error) {
					console.error('Could not handle push message:', error);
				}
			},
			onError: handleError,
		})
	);
	stream.start();
}

@NativeClass()
@JavaProxy('app.axium.PushService')
export class PushService extends android.app.Service {
	onStartCommand(): number {
		createChannels();

		if (android.os.Build.VERSION.SDK_INT >= 34) {
			this.startForeground(
				serviceNotificationId,
				serviceNotification(),
				android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
			);
		} else {
			this.startForeground(serviceNotificationId, serviceNotification());
		}

		if (!isEnabled()) {
			this.stopSelf();
			return android.app.Service.START_NOT_STICKY;
		}

		if (!stream) {
			setStatus('connecting');
			openStream();
		}

		return android.app.Service.START_STICKY;
	}

	onBind(): android.os.IBinder {
		return null!;
	}

	onDestroy(): void {
		stream?.stop();
		stream = null;
		super.onDestroy();
	}
}

@NativeClass()
@JavaProxy('app.axium.BootReceiver')
export class BootReceiver extends android.content.BroadcastReceiver {
	onReceive(): void {
		if (isEnabled() && readSetting<SelfRegistration>(settingKeys.self)) startService();
	}
}
