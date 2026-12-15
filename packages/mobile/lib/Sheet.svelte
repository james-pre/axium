<script lang="ts">
	import { animationsEnabled } from '@axium/mobile/ui';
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

	interface ModalView extends View {
		_dialogFragment?: { getDialog(): android.app.Dialog | null };
	}

	/** Turns the modal's dialog window into a full-width sheet at the bottom of the screen that slides away when closed. */
	function setup(event: EventData): void {
		const view = event.object as ModalView;
		const window = view._dialogFragment?.getDialog()?.getWindow();
		if (window) {
			window.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
			window.setGravity(android.view.Gravity.BOTTOM);
			window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT));
			window.getDecorView().setPadding(0, 0, 0, 0);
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

<stackLayout class="Sheet" onloaded={setup}>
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
