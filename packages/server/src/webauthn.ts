import type { PasskeyAuthOptions, PasskeyAuthResponse, PasskeyCreationOptions, PasskeyRegistration } from '@axium/core/passkeys';
import * as crypto from 'node:crypto';
import { promisify } from 'node:util';

type CBOR = number | string | boolean | null | undefined | Uint8Array | CBOR[] | Map<number | string, CBOR>;

const strictUTF8 = new TextDecoder('utf-8', { fatal: true });

const enum MajorType {
	Unsigned = 0,
	Negative = 1,
	Bytes = 2,
	Text = 3,
	Array = 4,
	Map = 5,
	Simple = 7,
}

const simpleValues = new Map<number, CBOR>([
	[20, false],
	[21, true],
	[22, null],
	[23, undefined],
]);

const maxDepth = 8;

/** Decodes the [CBOR](https://www.rfc-editor.org/rfc/rfc8949) item at `offset`, only accepting the subset that authenticators use. */
export function decodeCBOR(data: Uint8Array, offset: number = 0, depth: number = 0): [value: CBOR, end: number] {
	if (depth > maxDepth) throw new Error('CBOR is nested too deeply');

	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const initialByte = view.getUint8(offset++);
	const majorType = initialByte >> 5;
	const info = initialByte & 0b11111;

	if (majorType == MajorType.Simple) {
		if (!simpleValues.has(info)) throw new Error('Unsupported CBOR simple value');
		return [simpleValues.get(info), offset];
	}

	let argument = info;
	let minimum = 0;
	switch (info) {
		case 24:
			argument = view.getUint8(offset);
			minimum = 24;
			offset += 1;
			break;
		case 25:
			argument = view.getUint16(offset);
			minimum = 0x100;
			offset += 2;
			break;
		case 26:
			argument = view.getUint32(offset);
			minimum = 0x10000;
			offset += 4;
			break;
	}
	if (info > 26) throw new Error('Unsupported CBOR length');
	if (argument < minimum) throw new Error('CBOR length is not minimal');

	switch (majorType) {
		case MajorType.Unsigned:
			return [argument, offset];
		case MajorType.Negative:
			return [-1 - argument, offset];
		case MajorType.Bytes:
		case MajorType.Text: {
			const end = offset + argument;
			if (end > data.length) throw new Error('CBOR is truncated');
			const content = data.slice(offset, end);
			return [majorType == MajorType.Bytes ? content : strictUTF8.decode(content), end];
		}
		case MajorType.Array: {
			const items: CBOR[] = [];
			for (let i = 0; i < argument; i++) {
				const [item, end] = decodeCBOR(data, offset, depth + 1);
				items.push(item);
				offset = end;
			}
			return [items, offset];
		}
		case MajorType.Map: {
			const entries = new Map<number | string, CBOR>();
			for (let i = 0; i < argument; i++) {
				const [key, keyEnd] = decodeCBOR(data, offset, depth + 1);
				if (typeof key != 'number' && typeof key != 'string') throw new Error('Unsupported CBOR map key');
				if (entries.has(key)) throw new Error('Duplicate CBOR map key');
				const [value, end] = decodeCBOR(data, keyEnd, depth + 1);
				entries.set(key, value);
				offset = end;
			}
			return [entries, offset];
		}
		default:
			throw new Error('Unsupported CBOR type');
	}
}

interface Algorithm {
	keyType: number;
	curve?: number;
	hash: string | null;
	/** COSE key parameters by the name of their JWK equivalent */
	parameters: Record<string, number>;
	jwk: Record<string, string>;
}

/** Supported algorithms by COSE identifier, with the most preferred first */
const algorithms = new Map<number, Algorithm>([
	[-48, { keyType: 7, hash: null, parameters: { pub: -1 }, jwk: { kty: 'AKP', alg: 'ML-DSA-44' } }],
	[-35, { keyType: 2, curve: 2, hash: 'sha384', parameters: { x: -2, y: -3 }, jwk: { kty: 'EC', crv: 'P-384' } }],
	[-8, { keyType: 1, curve: 6, hash: null, parameters: { x: -2 }, jwk: { kty: 'OKP', crv: 'Ed25519' } }],
	[-7, { keyType: 2, curve: 1, hash: 'sha256', parameters: { x: -2, y: -3 }, jwk: { kty: 'EC', crv: 'P-256' } }],
	[-257, { keyType: 3, hash: 'sha256', parameters: { n: -1, e: -2 }, jwk: { kty: 'RSA' } }],
]);

const base64url = { alphabet: 'base64url', omitPadding: true } as const;

/** Imports a COSE public key. */
function importPublicKey(data: Uint8Array): { key: crypto.KeyObject; hash: string | null } {
	const [cose, end] = decodeCBOR(data);
	if (!(cose instanceof Map) || end != data.length) throw new Error('Public key is not a COSE key');

	const algorithm = algorithms.get(cose.get(3) as number);
	if (!algorithm) throw new Error('Unsupported public key algorithm');
	if (cose.get(1) !== algorithm.keyType) throw new Error('Public key type does not match its algorithm');
	if (algorithm.curve && cose.get(-1) !== algorithm.curve) throw new Error('Public key curve does not match its algorithm');

	const jwk = { ...algorithm.jwk };
	for (const [name, parameter] of Object.entries(algorithm.parameters)) {
		const value = cose.get(parameter);
		if (!(value instanceof Uint8Array)) throw new Error('Public key is missing a parameter');
		jwk[name] = value.toBase64(base64url);
	}

	return { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), hash: algorithm.hash };
}

export interface Expected {
	/** The challenge, or a function that checks whether it was issued */
	challenge: string | ((challenge: string) => boolean);
	origins: string[];
	rpId: string;
	requireUserVerification?: boolean;
}

/** Checks everything about a response other than its credential and signature. */
function checkResponse(
	{ id, rawId, response }: PasskeyRegistration | PasskeyAuthResponse,
	authenticatorData: Uint8Array,
	type: 'webauthn.create' | 'webauthn.get',
	expected: Expected
) {
	if (!id || id !== rawId) throw new Error('Invalid credential ID');

	const clientData = Uint8Array.fromBase64(response.clientDataJSON, { alphabet: 'base64url' });
	const client = JSON.parse(strictUTF8.decode(clientData));

	if (client.type !== type) throw new Error('Unexpected client data type');
	if (typeof client.challenge != 'string') throw new Error('Missing challenge');
	const isExpectedChallenge =
		typeof expected.challenge == 'function' ? expected.challenge(client.challenge) : client.challenge === expected.challenge;
	if (!isExpectedChallenge) throw new Error('Unexpected challenge');
	if (!expected.origins.includes(client.origin)) throw new Error('Unexpected origin');
	if (client.crossOrigin || client.topOrigin) throw new Error('Cross-origin use is not allowed');

	const parsed = parseAuthenticatorData(authenticatorData);
	if (!crypto.hash('sha256', expected.rpId, 'buffer').equals(parsed.rpIdHash)) throw new Error('Unexpected relying party');
	if (!parsed.userPresent) throw new Error('User was not present');
	if (expected.requireUserVerification && !parsed.userVerified) throw new Error('User was not verified');
	if (parsed.backedUp && !parsed.multiDevice) throw new Error('Single-device credential is marked as backed up');

	return { ...parsed, clientData };
}

/** Parses [authenticator data](https://www.w3.org/TR/webauthn-3/#sctn-authenticator-data). */
function parseAuthenticatorData(data: Uint8Array) {
	if (data.length < 37) throw new Error('Authenticator data is truncated');

	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const [userPresent, userVerified, multiDevice, backedUp, hasCredential, hasExtensions] = [0, 2, 3, 4, 6, 7].map(
		bit => !!(data[32] & (1 << bit))
	);
	let offset = 37;

	let credential: { id: string; publicKey: Uint8Array<ArrayBuffer> } | undefined;
	if (hasCredential) {
		if (data.length < 55) throw new Error('Authenticator data is truncated');
		const idEnd = 55 + view.getUint16(53);
		if (idEnd > data.length) throw new Error('Authenticator data is truncated');
		[, offset] = decodeCBOR(data, idEnd);
		credential = { id: data.subarray(55, idEnd).toBase64(base64url), publicKey: data.slice(idEnd, offset) };
	}

	if (hasExtensions) {
		let extensions;
		[extensions, offset] = decodeCBOR(data, offset);
		if (!(extensions instanceof Map)) throw new Error('Authenticator extensions are not a map');
	}

	if (offset != data.length) throw new Error('Authenticator data has trailing bytes');

	return {
		rpIdHash: data.subarray(0, 32),
		counter: view.getUint32(33),
		userPresent,
		userVerified,
		multiDevice,
		backedUp,
		credential,
	};
}

export interface NewCredential {
	id: string;
	/** A COSE key */
	publicKey: Uint8Array<ArrayBuffer>;
	counter: number;
	deviceType: 'singleDevice' | 'multiDevice';
	backedUp: boolean;
}

/** Verifies the registration of a passkey. The attestation statement is ignored since attestation is never requested. */
export function verifyRegistration(registration: PasskeyRegistration, expected: Expected): NewCredential {
	const [attestation] = decodeCBOR(Uint8Array.fromBase64(registration.response.attestationObject, { alphabet: 'base64url' }));
	const authenticatorData = attestation instanceof Map && attestation.get('authData');
	if (!(authenticatorData instanceof Uint8Array)) throw new Error('Attestation object has no authenticator data');

	const { credential, counter, multiDevice, backedUp } = checkResponse(registration, authenticatorData, 'webauthn.create', expected);
	if (!credential) throw new Error('Authenticator data has no credential');
	if (credential.id !== registration.id) throw new Error('Credential ID does not match authenticator data');
	importPublicKey(credential.publicKey);

	return { ...credential, counter, deviceType: multiDevice ? 'multiDevice' : 'singleDevice', backedUp };
}

const verifySignature = promisify(crypto.verify);

/**
 * Verifies an authentication with the `publicKey` of the passkey it is for, returning whether the signature is valid.
 * The signature counter is ignored since synced passkeys do not reliably increase it.
 */
export async function verifyAuthentication(
	authentication: PasskeyAuthResponse,
	publicKey: Uint8Array,
	expected: Expected
): Promise<boolean> {
	const authenticatorData = Uint8Array.fromBase64(authentication.response.authenticatorData, { alphabet: 'base64url' });
	const { clientData } = checkResponse(authentication, authenticatorData, 'webauthn.get', expected);

	const signed = new Uint8Array([...authenticatorData, ...crypto.hash('sha256', clientData, 'buffer')]);
	const signature = Uint8Array.fromBase64(authentication.response.signature, { alphabet: 'base64url' });
	const { key, hash } = importPublicKey(publicKey);
	return await verifySignature(hash, signed, key, signature);
}

/** How long clients have to respond, in milliseconds */
export const timeout = 60_000;

function createChallenge(): string {
	return crypto.randomBytes(32).toBase64(base64url);
}

interface KnownCredential {
	id: string;
	transports: string[];
}

export interface RegistrationInit extends Pick<PasskeyCreationOptions, 'rp'> {
	user: { id: Uint8Array; name: string; displayName: string };
	existing: KnownCredential[];
}

export function createRegistrationOptions({ rp, user, existing }: RegistrationInit): PasskeyCreationOptions {
	return {
		rp,
		user: { ...user, id: user.id.toBase64(base64url) },
		challenge: createChallenge(),
		pubKeyCredParams: [...algorithms.keys()].map(alg => ({ alg, type: 'public-key' })),
		timeout,
		excludeCredentials: existing.map(({ id, transports }) => ({ id, type: 'public-key', transports })),
		authenticatorSelection: {
			residentKey: 'preferred',
			requireResidentKey: false,
			userVerification: 'preferred',
			authenticatorAttachment: 'platform',
		},
		attestation: 'none',
	};
}

export function createAuthenticationOptions(
	rpId: string,
	userVerification: PasskeyAuthOptions['userVerification'],
	allowed?: KnownCredential[]
): PasskeyAuthOptions {
	return {
		rpId,
		challenge: createChallenge(),
		allowCredentials: allowed?.map(({ id, transports }) => ({ id, type: 'public-key', transports })),
		timeout,
		userVerification,
	};
}
