<script lang="ts">
	import { animationsEnabled, modalWindow } from '@axium/mobile/ui';
	import { CoreTypes, Screen, type EventData, type View } from '@nativescript/core';
	import type { Snippet } from 'svelte';

	const {
		children,
		keyboard = false,
	}: {
		children: Snippet;
		/** Whether to open the keyboard along with the sheet */
		keyboard?: boolean;
	} = $props();

	/** Lets the sheet reach the bottom of the screen, where it pads itself for the system navigation bar, while keeping it above the keyboard. */
	function extendBehindNavigation(view: View, window: android.view.Window): void {
		window.setDecorFitsSystemWindows(false);
		window.addFlags(android.view.WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN);
		const attributes = window.getAttributes();
		attributes.setFitInsetsTypes(android.view.WindowInsets.Type.ime());
		window.setAttributes(attributes);

		const sheet = view.android as android.view.View;
		let parent = sheet.getParent();
		while (parent instanceof android.view.View) {
			parent.setFitsSystemWindows(false);
			parent = parent.getParent();
		}

		// Makes room for the padding in the window
		view.once('layoutChanged', () => sheet.post(new java.lang.Runnable({ run: () => sheet.requestLayout() })));
	}

	/** Turns the modal's dialog window into a full-width sheet at the bottom of the screen that slides away when closed. */
	function setup(event: EventData): void {
		const view = event.object as View;
		const window = modalWindow(view);
		if (window) {
			window.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
			window.setGravity(android.view.Gravity.BOTTOM);
			window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT));
			window.getDecorView().setPadding(0, 0, 0, 0);
			if (android.os.Build.VERSION.SDK_INT >= 30) extendBehindNavigation(view, window);
			window.setWindowAnimations(android.R.style.Animation_InputMethod);
			if (keyboard) {
				const { SOFT_INPUT_ADJUST_RESIZE, SOFT_INPUT_STATE_ALWAYS_VISIBLE } = android.view.WindowManager.LayoutParams;
				window.setSoftInputMode(SOFT_INPUT_STATE_ALWAYS_VISIBLE | SOFT_INPUT_ADJUST_RESIZE);
			}
		}

		if (!animationsEnabled()) return;
		view.translateY = Screen.mainScreen.heightDIPs;
		view.once('layoutChanged', () => {
			view.translateY = view.getActualSize().height;
			void view.animate({ translate: { x: 0, y: 0 }, duration: 220, curve: CoreTypes.AnimationCurve.easeOut });
		});
	}
</script>

<stackLayout class="Sheet" androidOverflowEdge="none" onloaded={setup}>
	<stackLayout class="handle" horizontalAlignment="center" />
	{@render children()}
</stackLayout>

<style>
	.Sheet {
		background-color: var(--bg-menu);
		border-top-left-radius: 16;
		border-top-right-radius: 16;
		border-top-width: 1;
		border-color: var(--border-elevated-color);
		padding: 8 8 16 8;
	}

	.handle {
		width: 36;
		height: 4;
		border-radius: 2;
		background-color: var(--fg-disabled);
		margin-bottom: 8;
		opacity: 0.5;
	}
</style>
