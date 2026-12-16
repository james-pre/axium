import themes from '@axium/client/themes' with { type: 'json' };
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
		Once(root, { Declaration, Rule }) {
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

				rule.after(themeRules(Rule, Declaration));
			});
		},
	};
}
nativeTheme.postcss = true;

/**
 * Rules that set each theme's base variables on root views with its `theme-<name>` class
 * @param {typeof import('postcss').Rule} Rule
 * @param {typeof import('postcss').Declaration} Declaration
 */
function themeRules(Rule, Declaration) {
	return Object.entries(themes).flatMap(([name, variables]) => {
		const rule = new Rule({ selectors: [`.ns-root.theme-${name}`, `.ns-modal.theme-${name}`] });
		for (const [variable, value] of Object.entries(variables)) rule.append(new Declaration({ prop: '--' + variable, value }));
		if (variables['color-scheme'] != 'light') return [rule];

		const statusBar = new Rule({ selector: `.ns-root.theme-${name} Page` });
		statusBar.append(new Declaration({ prop: 'status-bar-style', value: 'dark' }));
		return [rule, statusBar];
	});
}
