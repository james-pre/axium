import { isEnabled, registerConnector, unregisterConnector } from './push';

const distributorAction = 'org.unifiedpush.android.distributor.';
const connectorAction = 'org.unifiedpush.android.connector.';

/** Longest token UnifiedPush allows, in bytes */
const maxTokenLength = 100;

function connectorIntent(application: string, action: string, token: string): android.content.Intent {
	return new android.content.Intent(connectorAction + action).setPackage(application).putExtra('token', token);
}

/** The package that sent a UnifiedPush request, from its shared identity or its `pi` extra */
function senderOf(receiver: android.content.BroadcastReceiver, intent: android.content.Intent): string | null {
	if (android.os.Build.VERSION.SDK_INT >= 34) {
		const sender = receiver.getSentFromPackage();
		if (sender) return sender;
	}

	const pending = androidx.core.content.IntentCompat.getParcelableExtra(intent, 'pi', android.app.PendingIntent.class);
	return pending?.getCreatorPackage() ?? null;
}

async function register(context: android.content.Context, token: string, application: string): Promise<void> {
	if (!isEnabled()) {
		context.sendBroadcast(connectorIntent(application, 'REGISTRATION_FAILED', token).putExtra('reason', 'ACTION_REQUIRED'));
		return;
	}

	try {
		const { endpoint } = await registerConnector(token, application);
		context.sendBroadcast(connectorIntent(application, 'NEW_ENDPOINT', token).putExtra('endpoint', endpoint));
	} catch (error) {
		console.warn('UnifiedPush registration failed:', error);
		context.sendBroadcast(connectorIntent(application, 'REGISTRATION_FAILED', token).putExtra('reason', 'NETWORK'));
	}
}

async function unregister(context: android.content.Context, token: string): Promise<void> {
	const connector = await unregisterConnector(token);
	if (connector) context.sendBroadcast(connectorIntent(connector.application, 'UNREGISTERED', token));
}

@NativeClass()
@JavaProxy('app.axium.UnifiedPushReceiver')
export class UnifiedPushReceiver extends android.content.BroadcastReceiver {
	onReceive(context: android.content.Context, intent: android.content.Intent): void {
		const token = intent.getStringExtra('token');
		if (!token || token.length > maxTokenLength) return;

		const action = intent.getAction();

		if (action == distributorAction + 'REGISTER') {
			const application = senderOf(this, intent);
			if (!application) return;
			const pending = this.goAsync();
			void register(context, token, application).finally(() => pending.finish());
			return;
		}

		if (action == distributorAction + 'UNREGISTER') {
			const pending = this.goAsync();
			void unregister(context, token).finally(() => pending.finish());
		}
	}
}

/** Tells a UnifiedPush app which package this distributor is. */
@NativeClass()
@JavaProxy('app.axium.UnifiedPushLinkActivity')
export class UnifiedPushLinkActivity extends android.app.Activity {
	onCreate(savedInstanceState: android.os.Bundle | null): void {
		super.onCreate(savedInstanceState);

		if (!this.getCallingPackage() || !this.getIntent().getData()) {
			this.setResult(android.app.Activity.RESULT_CANCELED);
			this.finish();
			return;
		}

		const identity = android.app.PendingIntent.getBroadcast(
			this as android.content.Context,
			0,
			new android.content.Intent('org.unifiedpush.dummy_app'),
			android.app.PendingIntent.FLAG_IMMUTABLE
		);
		this.setResult(android.app.Activity.RESULT_OK, new android.content.Intent().putExtra('pi', identity));
		this.finish();
	}
}
