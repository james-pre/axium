/** Creates an `int[]`, which NativeScript doesn't convert arrays of numbers to. */
export function intArray(...values: number[]): number[] {
	const array = Array.create('int', values.length);
	for (let i = 0; i < values.length; i++) array[i] = values[i];
	return array;
}
