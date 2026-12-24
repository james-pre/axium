/** Creates an `int[]`, which NativeScript doesn't convert arrays of numbers to. */
export function intArray(...values: number[]): number[] {
	const array = Array.create('int', values.length);
	for (let i = 0; i < values.length; i++) array[i] = values[i];
	return array;
}

/** Converts strings to a Java array, for methods that also accept other kinds of objects. */
export function stringArray(values: string[]): androidNative.Array<string> {
	const array = Array.create('java.lang.String', values.length);
	for (const [index, value] of values.entries()) array[index] = value;
	return array;
}

/** Creates a `long[]`, which NativeScript doesn't convert arrays of numbers to. */
export function longArray(...values: number[]): number[] {
	const array = Array.create('long', values.length);
	for (let i = 0; i < values.length; i++) array[i] = values[i];
	return array;
}

/** A file name that is always the same for a key, which can have any characters and length */
export function fileNameFor(key: string): string {
	return java.util.UUID.nameUUIDFromBytes(new java.lang.String(key).getBytes()).toString();
}
