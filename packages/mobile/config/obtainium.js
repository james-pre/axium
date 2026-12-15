// Regenerates the "Get it on Obtainium" button in the README of every Axium Android app
import { Monorepo, readPackage } from '@james-pre/monorepo';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const badge = 'https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png';

/** Matches an existing button, so it can be replaced in place. */
const button = /\[<img [^>]*alt="Get it on Obtainium"[^>]*>\]\([^)]*\)/;

const monorepo = Monorepo.find();
const root = readPackage(monorepo.root);
const repository = root.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

/**
 * The Obtainium settings for an app, which pick its releases out of every release in the repository.
 * @param {import('@james-pre/monorepo').Workspace} workspace
 * @param {string} about
 */
function settings(workspace, about) {
	return {
		includePrereleases: false,
		fallbackToOlderReleases: true,
		filterReleaseTitlesByRegEx: `^${workspace.id}@`,
		versionExtractionRegEx: '[^@]+$',
		matchGroupToUse: '',
		versionDetection: true,
		autoApkFilterByArch: true,
		about,
	};
}

for (const workspace of monorepo.workspaces) {
	const dir = join(monorepo.root, workspace.path);
	const configPath = join(dir, 'nativescript.config.ts');
	if (!existsSync(configPath)) continue;

	const { default: config } = await import(configPath);
	const pkg = readPackage(dir);
	if (!pkg.displayName || !pkg.description) throw new Error(`${workspace.path}/package.json needs a displayName and a description`);

	const app = {
		id: config.id,
		url: repository,
		author: pkg.author.replace(/\s*<.*>$/, ''),
		name: pkg.displayName,
		preferredApkIndex: 0,
		additionalSettings: JSON.stringify(settings(workspace, pkg.description)),
	};

	const link = 'https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/' + encodeURIComponent(JSON.stringify(app));
	const markdown = `[<img src="${badge}" alt="Get it on Obtainium" height="60">](${link})`;

	const readmePath = join(dir, 'README.md');
	const readme = readFileSync(readmePath, 'utf8');
	if (!button.test(readme)) throw new Error(`${workspace.path}/README.md has no Obtainium button to replace`);

	writeFileSync(readmePath, readme.replace(button, markdown));
	console.log('Updated', join(workspace.path, 'README.md'));
}
