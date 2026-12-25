import { onIntent } from '@axium/mobile/intents';
import { text } from '@james-pre/locales';
import { AndroidApplication, Application } from '@nativescript/core';

/** A sign-in that another app requested through `AccountManager` */
export interface AuthenticatorRequest {
	response: android.accounts.AccountAuthenticatorResponse;
	/** The account whose session needs renewing */
	account: string | null;
}

export const extraKeys = {
	account: 'app.axium.account',
} as const;

export let pendingRequest: AuthenticatorRequest | null = null;

function parseRequest(intent: android.content.Intent): AuthenticatorRequest | null {
	const response = androidx.core.content.IntentCompat.getParcelableExtra(
		intent,
		android.accounts.AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE,
		android.accounts.AccountAuthenticatorResponse.class
	);
	if (!response) return null;

	intent.removeExtra(android.accounts.AccountManager.KEY_ACCOUNT_AUTHENTICATOR_RESPONSE);

	return {
		response,
		account: intent.getStringExtra(extraKeys.account),
	};
}

/** Keeps the latest sign-in request from another app, cancelling it if the app closes before it is completed. */
export function listenForRequests(): void {
	onIntent(
		intent => {
			const request = parseRequest(intent);
			if (!request) return;
			cancelRequest();
			pendingRequest = request;
		},
		{ restored: true }
	);
	Application.android.on(AndroidApplication.activityDestroyedEvent, () => cancelRequest());
}

/** Hands the account and its token to the app that requested a sign-in. */
export function completeRequest(account: android.accounts.Account, token: string): boolean {
	if (!pendingRequest) return false;

	const result = new android.os.Bundle();
	result.putString(android.accounts.AccountManager.KEY_ACCOUNT_NAME, account.name);
	result.putString(android.accounts.AccountManager.KEY_ACCOUNT_TYPE, account.type);
	result.putString(android.accounts.AccountManager.KEY_AUTHTOKEN, token);
	pendingRequest.response.onResult(result);
	pendingRequest = null;
	return true;
}

export function cancelRequest(): void {
	pendingRequest?.response.onError(android.accounts.AccountManager.ERROR_CODE_CANCELED, text('mobile.account.sign_in_cancelled'));
	pendingRequest = null;
}
