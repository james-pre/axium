declare namespace svelteNative.JSX {
	interface IntrinsicElements {
		richText: IntrinsicElements['label'] & {
			tokens?: import('marked').Token[];
			onlink?: (event: import('../src/richText').LinkEventData) => void;
		};
	}
}
