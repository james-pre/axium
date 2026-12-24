import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

/** The end of imports that result in a web page */
export const webPageSuffix = '?webpage';

/** @param {string} entry A script to run in the page */
async function bundle(entry) {
	const { output } = await build({
		configFile: false,
		logLevel: 'warn',
		mode: 'production',
		plugins: [svelte({ configFile: false, compilerOptions: { css: 'injected', runes: true } })],
		build: {
			write: false,
			target: 'chrome120',
			modulePreload: false,
			rolldownOptions: { input: entry, output: { format: 'es', codeSplitting: false } },
		},
	});

	const script = output.find(file => file.type == 'chunk').code.replaceAll('</script', '<\\/script');
	return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body><script type="module">${script}</script></body>
</html>`;
}

/** Bundles scripts imported with `?webpage` into web pages for the shared `WebPage` component, which need nothing from a server. */
export function webPages() {
	return {
		name: 'axium-web-pages',
		enforce: 'pre',
		async resolveId(id, importer) {
			if (!id.endsWith(webPageSuffix)) return;
			const resolved = await this.resolve(id.slice(0, -webPageSuffix.length), importer, { skipSelf: true });
			return resolved && '\0' + resolved.id + webPageSuffix;
		},
		async load(id) {
			if (!id.endsWith(webPageSuffix)) return;
			return `export default ${JSON.stringify(await bundle(id.slice(1, -webPageSuffix.length)))};`;
		},
	};
}
