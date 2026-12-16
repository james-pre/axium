// Regenerates the "Get it on Obtainium" button in the README of every Axium Android app
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { obtainiumLink } from '../src/obtainium.ts';
import { mobileApp, mobileWorkspaces } from './apps.js';

const badge = 'https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png';

/** Matches an existing button, so it can be replaced in place. */
const button = /\[<img [^>]*alt="Get it on Obtainium"[^>]*>\]\([^)]*\)/;

for (const mobile of await mobileWorkspaces()) {
	if (!mobile.pkg.displayName) throw new Error(`${mobile.workspace.path}/package.json needs a displayName`);

	const link = 'https://apps.obtainium.imranr.dev/redirect?r=' + obtainiumLink(mobileApp(mobile, mobile.pkg.displayName));
	const markdown = `[<img src="${badge}" alt="Get it on Obtainium" height="60">](${link})`;

	const readmePath = join(mobile.dir, 'README.md');
	const readme = readFileSync(readmePath, 'utf8');
	if (!button.test(readme)) throw new Error(`${mobile.workspace.path}/README.md has no Obtainium button to replace`);

	writeFileSync(readmePath, readme.replace(button, markdown));
	console.log('Updated', join(mobile.workspace.path, 'README.md'));
}
