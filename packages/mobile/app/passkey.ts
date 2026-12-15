import { SignInCancelledError } from '@axium/mobile/account';
import { deviceName } from '@axium/mobile/device';
import { fetchAPI, setToken, token } from '@axium/client/requests';
import type { NewSessionResponse, Passkey } from '@axium/core';
import { PasskeyRegistration } from '@axium/core/passkeys';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';
import { useServer } from './session';

/** A passkey failure, with the platform's error for diagnosis. */
export class PasskeyError extends Error {
	constructor(
		public readonly code: 'none' | 'not_approved' | 'failed' | 'create_failed' | 'not_passkey',
		public readonly detail: string
	) {
		super(text(`mobile.passkey.${code}`));
	}
}

type CredentialException =
	androidx.credentials.exceptions.GetCredentialException | androidx.credentials.exceptions.CreateCredentialException;

function describeFail(error: CredentialException, failure: 'failed' | 'create_failed'): Error {
	const detail = `${error.getType()}: ${error.getErrorMessage() ?? ''}`;
	const { exceptions } = androidx.credentials;

	if (error instanceof exceptions.GetCredentialCancellationException || error instanceof exceptions.CreateCredentialCancellationException)
		return new SignInCancelledError();

	if (error instanceof exceptions.NoCredentialException) return new PasskeyError('none', detail);

	if (
		error instanceof exceptions.publickeycredential.GetPublicKeyCredentialDomException &&
		error.getDomError().getType().endsWith('SECURITY_ERROR')
	)
		return new PasskeyError('not_approved', detail);

	return new PasskeyError(failure, detail);
}

function activity(): android.app.Activity {
	const current = Utils.android.getCurrentActivity();
	if (!current) throw new Error(text('mobile.not_foreground'));
	return current;
}

function mainExecutor(context: android.app.Activity): java.util.concurrent.Executor {
	return androidx.core.content.ContextCompat.getMainExecutor(context.getApplicationContext());
}

/** Asks the device's credential providers to sign WebAuthn authentication `options` with a passkey. */
async function authenticate(options: object): Promise<any> {
	const current = activity();
	const request = new androidx.credentials.GetCredentialRequest.Builder()
		.addCredentialOption(new androidx.credentials.GetPublicKeyCredentialOption(JSON.stringify(options)))
		.build();

	const { promise, resolve, reject } = Promise.withResolvers<string>();

	androidx.credentials.CredentialManager.create(current).getCredentialAsync(
		current,
		request,
		new android.os.CancellationSignal(),
		mainExecutor(current),
		new androidx.credentials.CredentialManagerCallback({
			onResult(response) {
				const credential = response.getCredential();
				if (credential instanceof androidx.credentials.PublicKeyCredential) resolve(credential.getAuthenticationResponseJson());
				else reject(new PasskeyError('not_passkey', credential.getType()));
			},
			onError(error) {
				reject(describeFail(error, 'failed'));
			},
		})
	);

	return JSON.parse(await promise);
}

/** Asks the device's credential providers to create a passkey from WebAuthn registration `options`. */
async function register(options: object): Promise<unknown> {
	const current = activity();
	const { promise, resolve, reject } = Promise.withResolvers<string>();

	androidx.credentials.CredentialManager.create(current).createCredentialAsync(
		current,
		new androidx.credentials.CreatePublicKeyCredentialRequest(JSON.stringify(options)),
		new android.os.CancellationSignal(),
		mainExecutor(current),
		new androidx.credentials.CredentialManagerCallback({
			onResult(response) {
				if (response instanceof androidx.credentials.CreatePublicKeyCredentialResponse)
					resolve(response.getRegistrationResponseJson());
				else reject(new PasskeyError('not_passkey', response.getType()));
			},
			onError(error) {
				reject(describeFail(error, 'create_failed'));
			},
		})
	);

	return JSON.parse(await promise);
}

/** Signs in with a passkey from the device's credential providers, without a browser. */
export async function signInWithPasskey(origin: string): Promise<NewSessionResponse> {
	useServer(origin);
	const options = await fetchAPI('OPTIONS', 'login');
	const response = await authenticate(options);
	return await fetchAPI('POST', 'login', { ...response, client: deviceName() });
}

/** Creates a passkey for the user with the device's credential providers. */
export async function createPasskey(userId: string): Promise<Passkey> {
	const options = await fetchAPI('OPTIONS', 'users/:id/passkeys', {}, userId);
	const response = await register(options);
	return await fetchAPI('PUT', 'users/:id/passkeys', PasskeyRegistration.parse(response), userId);
}

/** Runs `action` with a short-lived elevated session, which the user approves with a passkey, then ends that session. */
export async function withElevation<T>(userId: string, action: () => Promise<T>): Promise<T> {
	const options = await fetchAPI('PUT', 'users/:id/auth', { type: 'action', client: deviceName() }, userId);
	const response = await authenticate(options);
	const elevated = await fetchAPI('POST', 'users/:id/auth', response, userId);

	const previous = token;
	setToken(elevated.token);
	try {
		return await action();
	} finally {
		await fetchAPI('DELETE', 'session').catch(() => {});
		setToken(previous);
	}
}
