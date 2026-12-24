import { registerNativeViewElement } from '@nativescript-community/svelte-native/dom';
import { GridLayout, Utils, type EventData } from '@nativescript/core';

export interface PageEventData extends EventData {
	/** -1 for the page before and 1 for the one after */
	direction: number;
}

export interface ScaleEventData extends EventData {
	object: Pager;
	/** The change since the last event */
	factor: number;
	/** The height in the pager that is pinched around */
	focus: number;
}

/** Shows the middle one of three children, with the ones beside it a swipe away. */
export class Pager extends GridLayout {
	declare nativeViewProtected: any;

	createNativeView(): any {
		const view = new app.axium.calendar.PagerLayout(this._context);
		view.setListener(
			new app.axium.calendar.PagerLayout.Listener({
				onStart: () => this.notify({ eventName: 'swipeStart', object: this }),
				onPage: direction => this.notify({ eventName: 'page', object: this, direction } as PageEventData),
				onScale: (factor, focus) =>
					this.notify({
						eventName: 'scale',
						object: this,
						factor,
						focus: Utils.layout.toDeviceIndependentPixels(focus),
					} as ScaleEventData),
				onScaleEnd: () => this.notify({ eventName: 'scaleEnd', object: this }),
			})
		);
		return view;
	}
}

registerNativeViewElement('pager', () => Pager);
