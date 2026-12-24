/** Where pages seem to be from, which gives them a secure context */
const baseURL = 'https://localhost/';

const mainThread = new android.os.Handler(android.os.Looper.getMainLooper());

export interface WebPageOptions {
	/** Runs the page's scripts, which is only safe for pages that are part of the app */
	scripts?: boolean;
	/** Runs with where a link goes when the user taps it */
	onlink?(href: string): void;
	/** Runs once the page can receive messages */
	onready?(): void;
	/** Runs with each message the page sends to the port it got */
	onmessage?(message: unknown): void;
}

@NativeClass()
class Client extends android.webkit.WebViewClient {
	declare page: WebPage;

	shouldOverrideUrlLoading(_view: android.webkit.WebView, request: any): boolean {
		const href = typeof request == 'string' ? request : (request as android.webkit.WebResourceRequest).getUrl().toString();
		if (!href.startsWith(baseURL)) this.page.options.onlink?.(href);
		return true;
	}

	onPageFinished(): void {
		this.page.connect();
	}

	onRenderProcessGone(): boolean {
		this.page.close();
		return true;
	}
}

@NativeClass()
class Receiver extends android.webkit.WebMessagePort.WebMessageCallback {
	declare page: WebPage;

	onMessage(_port: android.webkit.WebMessagePort, message: android.webkit.WebMessage): void {
		this.page.options.onmessage?.(JSON.parse(message.getData()));
	}
}

/** Shows a web page from a string. It can't read files, and links in it don't open in it. */
export class WebPage {
	readonly view: android.webkit.WebView;
	protected port?: android.webkit.WebMessagePort;
	protected closed = false;

	constructor(
		context: android.content.Context,
		readonly options: WebPageOptions
	) {
		this.view = new android.webkit.WebView(context);
		this.view.setBackgroundColor(android.graphics.Color.TRANSPARENT);
		const client = new Client();
		client.page = this;
		this.view.setWebViewClient(client);

		const settings = this.view.getSettings();
		settings.setJavaScriptEnabled(!!options.scripts);
		settings.setAllowFileAccess(false);
		settings.setAllowContentAccess(false);
		settings.setGeolocationEnabled(false);
		if (options.scripts) return;
		this.view.setVerticalScrollBarEnabled(false);

		// Shrinks content that is wider than the screen, which can then be zoomed
		settings.setUseWideViewPort(true);
		settings.setLoadWithOverviewMode(true);
		settings.setBuiltInZoomControls(true);
		settings.setDisplayZoomControls(false);
	}

	load(html: string): void {
		if (!this.closed) this.view.loadDataWithBaseURL(baseURL, html, 'text/html', 'utf-8', null!);
	}

	/** Gives the page's scripts a port for messages, once they have run. */
	connect(): void {
		if (this.closed || !this.options.scripts) return;
		this.port?.close();
		const [local, remote] = Array.from(this.view.createWebMessageChannel());
		const receiver = new Receiver();
		receiver.page = this;
		local.setWebMessageCallback(receiver, mainThread);
		this.port = local;

		const ports = Array.create('android.webkit.WebMessagePort', 1);
		ports[0] = remote;
		this.view.postWebMessage(new android.webkit.WebMessage('', ports), android.net.Uri.parse(baseURL));
		this.options.onready?.();
	}

	post(message: unknown): void {
		this.port?.postMessage(new android.webkit.WebMessage(JSON.stringify(message)));
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.port?.close();
		this.port = undefined;
		this.view.destroy();
	}
}
