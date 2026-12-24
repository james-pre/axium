declare namespace app.axium.files {
	/** Shows a PDF's pages in a column that can be scrolled and zoomed. */
	class PdfView extends android.view.View {
		constructor(context: android.content.Context, path: string);
		/** Frees the document, after which the view can't be used. */
		close(): void;
	}
}
