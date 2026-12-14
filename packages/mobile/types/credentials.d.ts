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
}

declare namespace androidx.credentials.exceptions {
	class GetCredentialException extends java.lang.Exception {
		getType(): string;
		getErrorMessage(): string | null;
	}

	class GetCredentialCancellationException extends GetCredentialException {}

	class NoCredentialException extends GetCredentialException {}
}

declare namespace androidx.credentials.exceptions.publickeycredential {
	class GetPublicKeyCredentialDomException extends androidx.credentials.exceptions.GetCredentialException {
		getDomError(): { getType(): string };
	}
}
