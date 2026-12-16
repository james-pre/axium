// Generates apps.json, the plugins' Android apps that the Axium app lists
import { Monorepo, readPackage } from '@james-pre/monorepo';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @typedef {import('../src/obtainium.ts').MobileApp} MobileApp
 * @typedef {{ workspace: import('@james-pre/monorepo').Workspace, dir: string, pkg: any, id: string }} MobileWorkspace
 */

const monorepo = Monorepo.find();

/**
 * The workspaces that build Android apps, with their app IDs
 * @returns {Promise<MobileWorkspace[]>}
 */
export async function mobileWorkspaces() {
	const found = [];

	for (const workspace of monorepo.workspaces) {
		const dir = join(monorepo.root, workspace.path);
		const configPath = join(dir, 'nativescript.config.ts');
		if (!existsSync(configPath)) continue;

		const { default: config } = await import(configPath);
		found.push({ workspace, dir, pkg: readPackage(dir), id: config.id });
	}

	return found;
}

/**
 * @param {MobileWorkspace} mobile
 * @param {string} name
 * @returns {MobileApp}
 */
export function mobileApp({ workspace, pkg, id }, name) {
	if (!pkg.description) throw new Error(`${workspace.path}/package.json needs a description`);

	return {
		package: id,
		workspace: workspace.id,
		name,
		description: pkg.description,
		author: pkg.author.replace(/\s*<.*>$/, ''),
		repository: pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''),
	};
}

/**
 * The Android apps of the plugins in the monorepo, built from their mobile workspaces
 * @returns {Promise<MobileApp[]>}
 */
export async function pluginApps() {
	const mobile = await mobileWorkspaces();
	const apps = [];

	for (const workspace of monorepo.workspaces) {
		const pkg = readPackage(join(monorepo.root, workspace.path));

		for (const app of pkg.axium?.apps ?? []) {
			if (!app.android) continue;
			const source = mobile.find(candidate => candidate.id == app.android.package);
			if (!source) continue;
			apps.push(mobileApp(source, app.name ?? source.pkg.displayName));
		}
	}

	return apps.sort((a, b) => a.name.localeCompare(b.name));
}

if (import.meta.main) {
	writeFileSync(join(import.meta.dirname, '../apps.json'), JSON.stringify(await pluginApps(), null, '\t') + '\n');
}
