import type { CoreTypes, EventData, View } from '@nativescript/core';
import type {} from '@nativescript-community/svelte-native/jsx/svelte-native-jsx-nativescript-core';

type Core = typeof import('@nativescript/core');

/** The view class an element creates, such as `TextField` for `textField` */
type ViewOf<Key> = Key extends string
	? Capitalize<Key> extends keyof Core
		? Core[Capitalize<Key>] extends abstract new (...args: any) => infer V
			? V
			: View
		: View
	: View;

/** NativeScript passes the view that fired an event as its `object` */
type WithSender<Handler, V> = Handler extends (args: infer Args) => infer Result ? (args: Args & { object: V }) => Result : Handler;

/** NativeScript converts attribute text to numbers, as it does for XML */
type NumberText<V> = V extends number ? V | `${number}` : V;

type Checked<T, K extends keyof T, V> = K extends `on${string}` ? WithSender<T[K], V> : NumberText<T[K]>;

type LowercaseKey<K> = K extends `on${string}` ? K : K extends string ? Lowercase<K> : K;

/** Attributes as Svelte's tooling checks them, which lowercases most names except event handlers */
type CheckedAttributes<T, V> = { [K in keyof T]: Checked<T, K, V> } & { [K in keyof T as LowercaseKey<K>]: Checked<T, K, V> };

interface EditableTextEvents {
	onblur?: (args: EventData) => void;
	onfocus?: (args: EventData) => void;
}

/** Platform settings of action items, which svelte-native sets through dotted attributes */
interface ActionItemPlatformAttributes {
	'android.systemIcon'?: string;
	'android.position'?: 'actionBar' | 'actionBarIfRoom' | 'popup';
	'ios.systemIcon'?: number;
	'ios.position'?: 'left' | 'right';
}

/** Attributes that svelte-native's generated typings leave out */
interface MissingAttributes {
	textField: EditableTextEvents & { onreturnPress?: (args: EventData) => void };
	textView: EditableTextEvents;
	label: { maxLines?: number };
	listView: { onlayoutChanged?: (args: EventData) => void };
	gridLayout: { onlayoutChanged?: (args: EventData) => void; androidOverflowEdge?: CoreTypes.AndroidOverflow };
	stackLayout: { androidOverflowEdge?: CoreTypes.AndroidOverflow };
	page: { androidOverflowEdge?: CoreTypes.AndroidOverflow };
	actionItem: ActionItemPlatformAttributes;
	navigationButton: ActionItemPlatformAttributes;
}

declare global {
	namespace svelteNative.JSX {
		type Attributes<Key extends keyof IntrinsicElements> = CheckedAttributes<
			IntrinsicElements[Key] & (Key extends keyof MissingAttributes ? MissingAttributes[Key] : unknown),
			ViewOf<Key>
		>;

		// svelte2tsx lowercases attribute names unless the namespace is `foreign`, which Svelte 5 no longer accepts
		function createElement<Key extends keyof IntrinsicElements>(element: Key | undefined | null, attrs: Attributes<Key>): any;
		function createElement<Key extends keyof IntrinsicElements, T>(
			element: Key | undefined | null,
			attrsEnhancers: T,
			attrs: Attributes<Key> & T
		): any;
	}
}
