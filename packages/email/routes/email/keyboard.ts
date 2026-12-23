/** Whether a key press is for a text field, a dialog or the browser instead of the page */
export function isTyping(event: KeyboardEvent): boolean {
	if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return true;
	if (document.querySelector('dialog:modal')) return true;
	const { target } = event;
	return target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select, dialog'));
}
