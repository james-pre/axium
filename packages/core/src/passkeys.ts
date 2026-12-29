import * as z from 'zod';

export const authenticatorAttachment = z.literal(['platform', 'cross-platform'] satisfies AuthenticatorAttachment[]).optional();

const PublicKeyCredentialType = z.literal(['public-key']);

/**
 * https://w3c.github.io/webauthn/#dictdef-publickeycredentialuserentityjson
 */
const PublicKeyCredentialUserEntity = z.object({
	id: z.base64url(),
	name: z.string(),
	displayName: z.string(),
});

/**
 * https://w3c.github.io/webauthn/#dictdef-publickeycredentialdescriptorjson
 */
const PublicKeyCredentialDescriptor = z.object({
	id: z.base64url(),
	type: PublicKeyCredentialType,
	transports: z.string().array().optional(),
});

const UserVerificationRequirement = z.literal(['required', 'preferred', 'discouraged']);

const AuthenticationExtensionsClientInputs = z.object({
	appid: z.string().optional(),
	credProps: z.boolean().optional(),
	hmacCreateSecret: z.boolean().optional(),
	minPinLength: z.boolean().optional(),
});

/**
 * ak/a/ `PublicKeyCredentialRequestOptionsJSON`
 */
export const PasskeyAuthOptions = z.object({
	challenge: z.base64url(),
	timeout: z.number().optional(),
	rpId: z.string().optional(),
	allowCredentials: PublicKeyCredentialDescriptor.array().optional(),
	userVerification: UserVerificationRequirement.optional(),
	extensions: AuthenticationExtensionsClientInputs.optional(),
}) satisfies z.ZodType<PublicKeyCredentialRequestOptionsJSON>;
export interface PasskeyAuthOptions extends z.infer<typeof PasskeyAuthOptions> {}

const PublicKeyCredentialRpEntity = z.object({
	id: z.string().optional(),
	name: z.string(),
});

const COSEAlgorithmIdentifier = z.number();

const PublicKeyCredentialParameters = z.object({
	alg: COSEAlgorithmIdentifier,
	type: PublicKeyCredentialType,
});

const ResidentKeyRequirement = z.literal(['required', 'preferred', 'discouraged']);

const AuthenticatorSelectionCriteria = z.object({
	authenticatorAttachment: authenticatorAttachment.optional(),
	requireResidentKey: z.boolean().optional(),
	residentKey: ResidentKeyRequirement.optional(),
	userVerification: UserVerificationRequirement.optional(),
});

const AttestationConveyancePreference = z.literal(['none', 'indirect', 'direct', 'enterprise']);

/**
 * a/k/a `PublicKeyCredentialCreationOptionsJSON`
 */
export const PasskeyCreationOptions = z.object({
	rp: PublicKeyCredentialRpEntity,
	user: PublicKeyCredentialUserEntity,
	challenge: z.base64url(),
	pubKeyCredParams: PublicKeyCredentialParameters.array(),
	timeout: z.number().optional(),
	excludeCredentials: PublicKeyCredentialDescriptor.array().optional(),
	authenticatorSelection: AuthenticatorSelectionCriteria.optional(),
	attestation: AttestationConveyancePreference.optional(),
}) satisfies z.ZodType<PublicKeyCredentialCreationOptionsJSON>;
export interface PasskeyCreationOptions extends z.infer<typeof PasskeyCreationOptions> {}

export const PasskeyRegistration = z.object({
	id: z.base64url(),
	rawId: z.base64url(),
	response: z.object({
		clientDataJSON: z.base64url(),
		attestationObject: z.base64url(),
		authenticatorData: z.string().optional(),
		transports: z.string().array().optional(),
		publicKeyAlgorithm: z.number().optional(),
		publicKey: z.string().optional(),
	}),
	authenticatorAttachment,
	clientExtensionResults: z.record(z.any(), z.any()),
	type: PublicKeyCredentialType,
});
export interface PasskeyRegistration extends z.infer<typeof PasskeyRegistration> {}

/**
 * POSTed to the `/users/:id/login` endpoint.
 */
export const PasskeyAuthResponse = z.object({
	id: z.base64url(),
	rawId: z.base64url(),
	response: z.object({
		clientDataJSON: z.base64url(),
		authenticatorData: z.base64url(),
		signature: z.base64url(),
		userHandle: z.string().optional(),
	}),
	authenticatorAttachment,
	clientExtensionResults: z.record(z.any(), z.any()),
	type: PublicKeyCredentialType,
});
export interface PasskeyAuthResponse extends z.infer<typeof PasskeyAuthResponse> {}

export const PasskeyLogin = PasskeyAuthResponse.extend({
	/** Names the session of a native client, which receives its token instead of a cookie */
	client: z.string().max(200).optional(),
});
export interface PasskeyLogin extends z.infer<typeof PasskeyLogin> {}

export const PasskeyChangeable = z.object({ name: z.string() }).partial();

export const Passkey = z.object({
	id: z.string(),
	name: z.string().nullish(),
	createdAt: z.coerce.date(),
	userId: z.uuid(),
	deviceType: z.literal(['singleDevice', 'multiDevice']),
	backedUp: z.boolean(),
	transports: z.string().array(),
});

export interface Passkey extends z.infer<typeof Passkey> {}
