import * as secrets from '@axium/server/secrets';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { decodeUTF8, encodeUTF8 } from 'utilium';
import * as z from 'zod';
import { AccountError } from './problems.js';

/** The passwords of an external account */
export const Credentials = z.object({
	incoming: z.string(),
	/** Only set if it is different */
	outgoing: z.string().optional(),
});
export interface Credentials extends z.infer<typeof Credentials> {}

const algorithm = 'aes-256-gcm';

/** Lengths in bytes */
const keyLength = 32,
	ivLength = 12,
	tagLength = 16;

const secretId = secrets.idFor('accounts_key', '@axium/email');

function findKey(): Uint8Array | undefined {
	const secret = secrets.get(secretId);
	return secret && Uint8Array.fromBase64(secret.value);
}

/** The key that passwords are encrypted with, which other server processes may have created */
function getKey(): Uint8Array {
	const existing = findKey();
	if (existing) return existing;

	secrets.load();
	const added = findKey();
	if (added) return added;

	const key = new Uint8Array(randomBytes(keyLength));
	secrets.set(secretId, key.toBase64());
	return key;
}

/** Encrypt the passwords of an account, so that they can only be used for it */
export function encrypt(accountId: string, credentials: Credentials): Uint8Array<ArrayBuffer> {
	const iv = randomBytes(ivLength);
	const cipher = createCipheriv(algorithm, getKey(), iv).setAAD(encodeUTF8(accountId));
	const content = [cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()];
	return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), ...content]));
}

export function decrypt(accountId: string, encrypted: Uint8Array): Credentials {
	try {
		const decipher = createDecipheriv(algorithm, getKey(), encrypted.subarray(0, ivLength), { authTagLength: tagLength })
			.setAAD(encodeUTF8(accountId))
			.setAuthTag(encrypted.subarray(ivLength, ivLength + tagLength));
		const content = [decipher.update(encrypted.subarray(ivLength + tagLength)), decipher.final()];
		return Credentials.parse(JSON.parse(decodeUTF8(new Uint8Array(Buffer.concat(content)))));
	} catch (cause) {
		throw new AccountError('login', 'The saved password can not be read', { cause });
	}
}
