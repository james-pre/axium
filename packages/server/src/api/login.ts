/** Log in with a discoverable passkey, without knowing the user ahead of time. */
import type { Result } from '@axium/core/api';
import { PasskeyLogin } from '@axium/core/passkeys';
import { getPasskey, getUser, webAuthnOrigins } from '../auth.js';
import config from '../config.js';
import { createSessionData, error, parseBody, withError } from '../requests.js';
import { addRoute } from '../routes.js';
import { createAuthenticationOptions, timeout, verifyAuthentication } from '../webauthn.js';

const challenges = new Set<string>();

function OPTIONS(): Result<'OPTIONS', 'login'> {
	const options = createAuthenticationOptions(config.auth.rp_id, 'preferred');

	challenges.add(options.challenge);
	setTimeout(() => challenges.delete(options.challenge), timeout).unref();

	return options;
}

async function POST(request: Request) {
	const { client, ...response } = await parseBody(request, PasskeyLogin);

	const passkey = await getPasskey(response.id).catch(withError('Passkey does not exist', 404));

	const user = await getUser(passkey.userId).catch(withError('User does not exist', 404));
	if (user.isSuspended) error(403, 'User is suspended');

	const verified = await verifyAuthentication(response, passkey.publicKey, {
		challenge: challenge => challenges.delete(challenge),
		origins: webAuthnOrigins(),
		rpId: config.auth.rp_id,
	}).catch(withError('Verification failed', 400));

	if (!verified) error(401, 'Verification failed');

	return await createSessionData(passkey.userId, request, client ? { noCookie: true, name: client } : {});
}

addRoute({
	path: '/api/login',
	params: {},
	OPTIONS,
	POST,
});
