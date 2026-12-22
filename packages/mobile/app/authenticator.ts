import { accountType } from '@axium/mobile/account';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { extraKeys } from './requests';

function signInIntent(
	context: android.content.Context,
	response: android.accounts.AccountAuthenticatorResponse,
	account?: android.accounts.Account
): android.os.Bundle {
	const intent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName())!;
	intent.putExtra(android.accounts.AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE, response);
	if (account) intent.putExtra(extraKeys.account, account.name);

	const result = new android.os.Bundle();
	result.putParcelable(android.accounts.AccountManager.KEY_INTENT, intent);
	return result;
}

function accountResult(account: android.accounts.Account, token?: string): android.os.Bundle {
	const result = new android.os.Bundle();
	result.putString(android.accounts.AccountManager.KEY_ACCOUNT_NAME, account.name);
	result.putString(android.accounts.AccountManager.KEY_ACCOUNT_TYPE, account.type);
	if (token) result.putString(android.accounts.AccountManager.KEY_AUTHTOKEN, token);
	return result;
}

@NativeClass()
class Authenticator extends android.accounts.AbstractAccountAuthenticator {
	declare context: android.content.Context;

	constructor() {
		super(Utils.android.getApplicationContext());
		const authenticator = globalThis.__native(this);
		authenticator.context = Utils.android.getApplicationContext();
		return authenticator;
	}

	addAccount(response: android.accounts.AccountAuthenticatorResponse): android.os.Bundle {
		const existing = android.accounts.AccountManager.get(this.context).getAccountsByType(accountType);
		if (existing.length) return accountResult(existing[0]);
		return signInIntent(this.context, response);
	}

	getAuthToken(
		response: android.accounts.AccountAuthenticatorResponse,
		account: android.accounts.Account,
		tokenType: string
	): android.os.Bundle {
		const token = android.accounts.AccountManager.get(this.context).peekAuthToken(account, tokenType);
		if (token) return accountResult(account, token);
		return signInIntent(this.context, response, account);
	}

	updateCredentials(response: android.accounts.AccountAuthenticatorResponse, account: android.accounts.Account): android.os.Bundle {
		return signInIntent(this.context, response, account);
	}

	getAuthTokenLabel(): string {
		return text('mobile.account.token_label');
	}

	confirmCredentials(response: android.accounts.AccountAuthenticatorResponse, account: android.accounts.Account): android.os.Bundle {
		return signInIntent(this.context, response, account);
	}

	editProperties(): android.os.Bundle {
		throw new java.lang.UnsupportedOperationException();
	}

	hasFeatures(): android.os.Bundle {
		const result = new android.os.Bundle();
		result.putBoolean(android.accounts.AccountManager.KEY_BOOLEAN_RESULT, false);
		return result;
	}
}

@NativeClass()
@JavaProxy('app.axium.AuthenticatorService')
export class AuthenticatorService extends android.app.Service {
	onBind(): android.os.IBinder {
		return new Authenticator().getIBinder();
	}
}
