declare namespace app.axium.push {
	class WebPush {
		static generate(): WebPush;
		static restore(privateKey: string, publicKey: string, auth: string): WebPush;
		static decode(value: string): androidNative.Array<number>;
		static encode(value: androidNative.Array<number>): string;
		privateKey(): string;
		publicKey(): string;
		auth(): string;
		decrypt(message: string): string;
	}

	class RelayStream {
		constructor(context: android.content.Context, url: string, token: string, listener: RelayStream.Listener);
		start(): void;
		stop(): void;
		setToken(token: string): void;
		reconnect(): void;
	}

	namespace RelayStream {
		class Listener {
			constructor(implementation: { onOpen(): void; onMessage(line: string): void; onError(status: number, message: string): void });
		}
	}
}
