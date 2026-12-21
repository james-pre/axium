// Generates apps.json, the plugins' Android apps that the Axium app lists
import { Monorepo, readPackage } from '@james-pre/monorepo';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * @typedef {import('../src/obtainium.ts').MobileApp} MobileApp
 * @typedef {import('@james-pre/monorepo').Workspace} Workspace
 * @typedef {{ workspace: Workspace, dir: string, pkg: any, id: string, owner: Workspace, ownerPackage: any }} MobileWorkspace
 */

const monorepo = Monorepo.find();

/**
 * The workspaces that build Android apps, with their app IDs.
 * A plugin's app is owned by the plugin that contains it, which describes, versions and releases it.
 * @returns {Promise<MobileWorkspace[]>}
 */
export async function mobileWorkspaces() {
	const found = [];

	for (const workspace of monorepo.workspaces) {
		const dir = join(monorepo.root, workspace.path);
		const configPath = join(dir, 'nativescript.config.ts');
		if (!existsSync(configPath)) continue;

		const { default: config } = await import(configPath);
		const owner = monorepo.workspaces.find(candidate => join(monorepo.root, candidate.path) == dirname(dir)) ?? workspace;
		found.push({
			workspace,
			dir,
			pkg: readPackage(dir),
			id: config.id,
			owner,
			ownerPackage: readPackage(join(monorepo.root, owner.path)),
		});
	}

	return found;
}

/**
 * @param {MobileWorkspace} mobile
 * @returns {MobileApp}
 */
export function mobileApp({ owner, ownerPackage, id }) {
	const name = ownerPackage.axium?.apps?.find(app => app.android?.package == id)?.name ?? ownerPackage.displayName;
	if (!name) throw new Error(`${owner.path}/package.json needs a name for ${id}`);
	if (!ownerPackage.description) throw new Error(`${owner.path}/package.json needs a description`);

	return {
		package: id,
		workspace: owner.id,
		name,
		description: ownerPackage.description,
		author: ownerPackage.author.replace(/\s*<.*>$/, ''),
		repository: ownerPackage.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''),
	};
}

/**
 * The Android apps of the plugins in the monorepo
 * @returns {Promise<MobileApp[]>}
 */
export async function pluginApps() {
	const mobile = await mobileWorkspaces();
	return mobile
		.filter(app => app.owner != app.workspace)
		.map(mobileApp)
		.sort((a, b) => a.name.localeCompare(b.name));
}

if (import.meta.main) {
	writeFileSync(join(import.meta.dirname, '../apps.json'), JSON.stringify(await pluginApps(), null, '\t') + '\n');
}
