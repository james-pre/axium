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
