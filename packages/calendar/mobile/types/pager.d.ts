declare namespace app.axium.calendar {
	class PagerLayout extends android.view.ViewGroup {
		constructor(context: android.content.Context);
		setListener(listener: PagerLayout.Listener): void;
	}

	namespace PagerLayout {
		class Listener {
			constructor(implementation: {
				onStart(): void;
				onPage(direction: number): void;
				onScale(factor: number, focus: number): void;
				onScaleEnd(): void;
			});
		}
	}
}

declare namespace svelteNative.JSX {
	interface IntrinsicElements {
		pager: IntrinsicElements['gridLayout'] & {
			onswipeStart?: () => void;
			onpage?: (event: import('../app/pager').PageEventData) => void;
			onscale?: (event: import('../app/pager').ScaleEventData) => void;
			onscaleEnd?: () => void;
		};
	}
}
