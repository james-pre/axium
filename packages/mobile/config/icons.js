import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const prefix = '@axium/mobile/icons/';

const spritesDir = join(dirname(fileURLToPath(import.meta.resolve('@axium/client/package.json'))), 'assets/icons');

const mimeModule = prefix + 'mime';

const mimeIconsPath = join(dirname(fileURLToPath(import.meta.resolve('@axium/core/package.json'))), 'data/mime-icons.json');

/**
 * Serves `@axium/mobile/icons/<style>/<name>` (or `<name>` for solid icons) from `@axium/client`'s Font Awesome sprites,
 * so each app bundles only the icons it imports.
 * `@axium/mobile/icons/mime` has every icon `forMime` from `@axium/core/icons` can return, by name.
 */
export function axiumIcons() {
	/** @type {Map<string, Map<string, { viewBox: string, body: string }>>} */
	const sprites = new Map();

	function sprite(style) {
		if (sprites.has(style)) return sprites.get(style);
		const symbols = new Map();
		const source = readFileSync(join(spritesDir, style + '.svg'), 'utf8');
		for (const [, id, viewBox, body] of source.matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)) {
			symbols.set(id, { viewBox, body });
		}
		sprites.set(style, symbols);
		return symbols;
	}

	return {
		name: 'axium-icons',
		enforce: 'pre',
		resolveId(id) {
			if (id.startsWith(prefix)) return '\0' + id;
		},
		load(id) {
			if (id == '\0' + mimeModule) {
				const names = [...new Set(['file', ...Object.values(JSON.parse(readFileSync(mimeIconsPath, 'utf8')))])];
				const imports = names.map((name, i) => `import icon${i} from '${prefix + name}';`);
				const entries = names.map((name, i) => `${JSON.stringify(name)}: icon${i}`);
				return `${imports.join('\n')}\nexport default { ${entries.join(', ')} };`;
			}
			if (!id.startsWith('\0' + prefix)) return;
			const parts = id.slice(prefix.length + 1).split('/');
			const [style, name] = parts.length == 1 ? ['solid', parts[0]] : parts;
			const symbol = sprite(style).get(name);
			if (!symbol) this.error(`There is no ${style} icon named "${name}"`);
			const [, , width, height] = symbol.viewBox.split(' ').map(Number);
			const paths = [...symbol.body.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map(([, data]) => data);
			return `export default ${JSON.stringify({ width, height, paths })};`;
		},
	};
}
