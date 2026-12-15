declare namespace androidx.credentials {
	class GetPublicKeyCredentialOption {
		constructor(requestJson: string);
	}

	class GetCredentialRequest {
		static Builder: typeof GetCredentialRequestBuilder;
	}

	class GetCredentialRequestBuilder {
		addCredentialOption(option: GetPublicKeyCredentialOption): GetCredentialRequestBuilder;
		build(): GetCredentialRequest;
	}

	class Credential {
		getType(): string;
	}

	class PublicKeyCredential extends Credential {
		getAuthenticationResponseJson(): string;
	}

	class GetCredentialResponse {
		getCredential(): Credential;
	}

	class CredentialManagerCallback<Result, Failure> {
		constructor(implementation: { onResult(result: Result): void; onError(error: Failure): void });
	}

	class CredentialManager {
		static create(activity: android.app.Activity): CredentialManager;
		getCredentialAsync(
			activity: android.app.Activity,
			request: GetCredentialRequest,
			cancellationSignal: android.os.CancellationSignal | null,
			executor: java.util.concurrent.Executor,
			callback: CredentialManagerCallback<GetCredentialResponse, exceptions.GetCredentialException>
		): void;
	}

	class CreatePublicKeyCredentialRequest {
		constructor(requestJson: string);
	}

	class CreateCredentialResponse {
		getType(): string;
	}

	class CreatePublicKeyCredentialResponse extends CreateCredentialResponse {
		getRegistrationResponseJson(): string;
	}

	interface CredentialManager {
		createCredentialAsync(
			context: android.app.Activity,
			request: CreatePublicKeyCredentialRequest,
			cancellationSignal: android.os.CancellationSignal | null,
			executor: java.util.concurrent.Executor,
			callback: CredentialManagerCallback<CreateCredentialResponse, exceptions.CreateCredentialException>
		): void;
	}
}

declare namespace androidx.credentials.exceptions {
	class GetCredentialException extends java.lang.Exception {
		getType(): string;
		getErrorMessage(): string | null;
	}

	class GetCredentialCancellationException extends GetCredentialException {}

	class NoCredentialException extends GetCredentialException {}

	class CreateCredentialException extends java.lang.Exception {
		getType(): string;
		getErrorMessage(): string | null;
	}

	class CreateCredentialCancellationException extends CreateCredentialException {}
}

declare namespace androidx.credentials.exceptions.publickeycredential {
	class GetPublicKeyCredentialDomException extends androidx.credentials.exceptions.GetCredentialException {
		getDomError(): { getType(): string };
	}
}
