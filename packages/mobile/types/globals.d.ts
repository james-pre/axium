interface ArrayBufferConstructor {
	/** Wraps the memory of a direct Java `ByteBuffer`. */
	from(buffer: java.nio.ByteBuffer): ArrayBuffer;
}

declare namespace com.tns {
	class NativeScriptApplication {
		static getInstance(): android.content.Context;
	}
}
