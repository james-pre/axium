import { mediaExtensions, mediaTypes, type MediaExt } from '../common.js';

/** What uploads need from a file, so they can be browser files or ones from a phone */
export interface UploadFile {
	name: string;
	/** In bytes */
	size: number;
	type: string;
	stream(): ReadableStream<Uint8Array<ArrayBuffer>>;
}

export interface LocatedFile<File extends { name: string } = UploadFile> {
	file: File;
	/** The directories the file was found in, relative to what the user picked */
	directories: string[];
}

/** Split a file name into its base name and lowercased extension */
function splitExtension(name: string): [base: string, extension: string] {
	const dot = name.lastIndexOf('.');
	return dot < 1 ? [name, ''] : [name.slice(0, dot), name.slice(dot).toLowerCase()];
}

/** Whether a file's extension is for a container that can be uploaded */
export function isMediaFile({ name }: { name: string }): boolean {
	return mediaExtensions.includes(splitExtension(name)[1] as MediaExt);
}

/** The MIME type to upload a file as, using its extension when the platform doesn't recognize the container */
export function mediaTypeOf({ name, type }: { name: string; type: string }): string {
	return mediaTypes[splitExtension(name)[1] as MediaExt] ?? type;
}

/** How a season number can be introduced: `S01`, `Season 01` */
const seasonPrefix = 's(?:eason)?';

/** How an episode number can be introduced: `E07`, `Ep07`, `Episode 07` */
const episodePrefix = 'e(?:pisode|p)?';

/**
 * Anything that isn't a letter or a digit separates words, so `_`, `.`, `-` and spaces all count.
 * `\b` is not used here since it treats `_` as part of a word.
 */
const boundary = '[^a-z0-9]';

/** A number on its own, e.g. `07` */
function parseBare(part: string): number | null {
	return /^\d+$/.test(part.trim()) ? Number(part.trim()) : null;
}

/** A prefixed number anywhere in `part`, so long as it starts and ends on a word boundary, e.g. `E07` in `Show_E07_1080p` */
function parsePrefixed(part: string, prefix: string): number | null {
	const match = new RegExp(`(?:^|${boundary})${prefix}${boundary}*(\\d+)(?![a-z0-9])`, 'i').exec(part);
	return match ? Number(match[1]) : null;
}

/** The season or episode number a name gives, either as the whole name (`07`) or as a prefixed part of it (`E07`, `Ep 7`) */
function parseNumbered(part: string, prefix: string): number | null {
	return parseBare(part) ?? parsePrefixed(part, prefix);
}

export interface EpisodeTarget {
	season: number;
	episode: number;
}

/** A file that couldn't be resolved to an episode, as the key of the message explaining why */
export type Unresolved = string;

/** Both numbers at once, e.g. `S01E07`, `Duck.S1Ep1`, or `Example_S01E01` */
const codePattern = new RegExp(
	`(?:^|${boundary})${seasonPrefix}${boundary}*(\\d+)${boundary}*${episodePrefix}${boundary}*(\\d+)(?![a-z0-9])`,
	'i'
);

function parseCode(base: string): EpisodeTarget | null {
	const match = codePattern.exec(base);
	return match ? { season: Number(match[1]), episode: Number(match[2]) } : null;
}

type EpisodeResolver = (file: LocatedFile<{ name: string }>) => EpisodeTarget | Unresolved;

/**
 * Which episode a file added to a show is for.
 * Either the name contains an `S01E07` code, or it gives an episode number inside an `S01`/`01` directory.
 */
export const showTarget: EpisodeResolver = ({ file, directories }) => {
	const [base] = splitExtension(file.name);

	const code = parseCode(base);
	if (code) return code;

	const directory = directories.at(-1);
	if (!directory) return 'kino.invalid_show_files';

	const season = parseNumbered(directory, seasonPrefix);
	const episode = parseNumbered(base, episodePrefix);
	return season === null || episode === null ? 'kino.invalid_show_files' : { season, episode };
};

/** Which episode a file added to a season is for. The season is already known, so only the number matters. */
export function seasonTarget(season: number): EpisodeResolver {
	return ({ file }) => {
		const [base] = splitExtension(file.name);

		const code = parseCode(base);
		if (code) return code.season == season ? code : 'kino.wrong_season_files';

		const episode = parseNumbered(base, episodePrefix);
		return episode === null ? 'kino.invalid_season_files' : { season, episode };
	};
}

export interface PendingEpisode<File extends { name: string } = UploadFile> extends EpisodeTarget {
	file: File;
}

export interface ResolvedEpisodes<File extends { name: string }> {
	/** In episode order */
	uploads: PendingEpisode<File>[];
	/** The paths of files that couldn't be resolved, by the key of the message explaining why */
	invalid: Map<Unresolved, string[]>;
}

/** Resolve every file to the episode it is for. */
export function resolveEpisodes<File extends { name: string }>(
	files: LocatedFile<File>[],
	resolve: EpisodeResolver
): ResolvedEpisodes<File> {
	const uploads: PendingEpisode<File>[] = [];
	const invalid = new Map<Unresolved, string[]>();

	for (const located of files) {
		const target = resolve(located);

		if (typeof target != 'string') {
			uploads.push({ file: located.file, ...target });
			continue;
		}

		const path = [...located.directories, located.file.name].join('/');
		invalid.set(target, [...(invalid.get(target) ?? []), path]);
	}

	uploads.sort((a, b) => a.season - b.season || a.episode - b.episode);

	return { uploads, invalid };
}
