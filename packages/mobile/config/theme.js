import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientRoot = dirname(fileURLToPath(import.meta.resolve('@axium/client/package.json', import.meta.url)));

export const themeFile = join(clientRoot, 'assets/theme.css');

/**
 * A PostCSS plugin that adapts `@axium/client`'s web theme for NativeScript
 * @returns {import('postcss').Plugin}
 */
export function nativeTheme() {
	return {
		postcssPlugin: 'axium-native-theme',
		Once(root, { Declaration }) {
			const initialValues = [];

			root.walkAtRules('property', rule => {
				if (rule.source?.input.file != themeFile) return;
				const initial = rule.nodes?.find(node => node.type == 'decl' && node.prop == 'initial-value');
				if (initial) initialValues.push(new Declaration({ prop: rule.params, value: initial.value }));
				rule.remove();
			});

			root.walkRules(rule => {
				if (rule.source?.input.file != themeFile || !rule.selectors.includes('html')) return;
				rule.selectors = rule.selectors.flatMap(selector => (selector == 'html' ? ['.ns-root', '.ns-modal'] : [selector]));
				rule.prepend(...initialValues.map(declaration => declaration.clone()));

				rule.walkDecls(/^--border-/, declaration => {
					const color = /^\S+\s+solid\s+(.+)$/.exec(declaration.value)?.[1];
					if (color) declaration.after(new Declaration({ prop: declaration.prop + '-color', value: color }));
				});
			});
		},
	};
}
nativeTheme.postcss = true;
