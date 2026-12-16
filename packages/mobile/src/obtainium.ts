export interface MobileApp {
	package: string;
	/** The workspace ID, which prefixes the titles of the app's releases */
	workspace: string;
	name: string;
	description: string;
	author: string;
	/** The GitHub repository the app is released from */
	repository: string;
}

/** The `obtainium://app/` link that adds an app to Obtainium, with settings that pick its releases out of every release in the repository */
export function obtainiumLink(app: MobileApp): string {
	const obtainium = {
		id: app.package,
		url: app.repository,
		author: app.author,
		name: app.name,
		preferredApkIndex: 0,
		additionalSettings: JSON.stringify({
			includePrereleases: false,
			fallbackToOlderReleases: true,
			filterReleaseTitlesByRegEx: `^${app.workspace}@`,
			versionExtractionRegEx: '[^@]+$',
			matchGroupToUse: '',
			versionDetection: true,
			autoApkFilterByArch: true,
			about: app.description,
		}),
	};

	return 'obtainium://app/' + encodeURIComponent(JSON.stringify(obtainium));
}
