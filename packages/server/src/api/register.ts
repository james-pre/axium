/** Register a new user. */
import type { AsyncResult } from '@axium/core/api';
import { UserRegistration, UserRegistrationInit } from '@axium/core/user';
import { randomUUID } from 'node:crypto';
import { encodeUUID } from 'utilium';
import { audit } from '../audit.js';
import { createPasskey, getUser, webAuthnOrigins } from '../auth.js';
import config from '../config.js';
import { database as db } from '../db/index.js';
import { createSessionData, error, parseBody, withError } from '../requests.js';
import { addRoute } from '../routes.js';
import { createRegistrationOptions, timeout, verifyRegistration } from '../webauthn.js';

// Map of user ID => challenge
const registrations = new Map<string, string>();

async function PUT(request: Request): AsyncResult<'PUT', 'register'> {
	if (!config.allow_new_users) error(409, 'New user registration is disabled');

	const { name, username } = await parseBody(request, UserRegistrationInit);

	const userId = randomUUID();
	const user = await getUser(userId).catch(() => null);
	if (user) error(409, 'Generated UUID is already in use, please retry.');

	const options = createRegistrationOptions({
		rp: { name: config.name, id: config.auth.rp_id },
		user: { id: encodeUUID(userId), name: username, displayName: name },
		existing: [],
	});

	registrations.set(userId, options.challenge);
	setTimeout(() => registrations.delete(userId), timeout).unref();

	return { userId, options };
}

async function POST(request: Request) {
	if (!config.allow_new_users) error(409, 'New user registration is disabled');

	const { userId, username, name, response } = await parseBody(request, UserRegistration);

	const existing = await db.selectFrom('users').selectAll().where('username', '=', username).executeTakeFirst();
	if (existing) error(409, 'Username already in use');

	const expectedChallenge = registrations.get(userId);
	if (!expectedChallenge) error(404, 'No registration challenge found for this user');
	registrations.delete(userId);

	const credential = await Promise.try(verifyRegistration, response, {
		challenge: expectedChallenge,
		origins: webAuthnOrigins(),
		rpId: config.auth.rp_id,
	}).catch(withError('Verification failed', 400));

	await db.insertInto('users').values({ id: userId, name, username }).executeTakeFirstOrThrow().catch(withError('Failed to create user'));

	await audit('user_created', userId);

	await createPasskey({ ...credential, userId, transports: response.response.transports ?? [] }).catch(
		withError('Failed to create passkey', 500)
	);

	return await createSessionData(userId, request);
}

addRoute({
	path: '/api/register',
	params: {},
	PUT,
	POST,
});
