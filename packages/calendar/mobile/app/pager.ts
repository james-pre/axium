import { registerNativeViewElement } from '@nativescript-community/svelte-native/dom';
import { GridLayout, type EventData } from '@nativescript/core';

export interface PageEventData extends EventData {
	/** -1 for the page before and 1 for the one after */
	direction: number;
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
			})
		);
		return view;
	}
}

registerNativeViewElement('pager', () => Pager);
