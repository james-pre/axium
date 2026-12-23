declare namespace svelteNative.JSX {
	interface IntrinsicElements {
		richText: IntrinsicElements['label'] & {
			tokens?: import('marked').Token[];
			onlink?: (event: import('../app/richText').LinkEventData) => void;
		};
	}
}
