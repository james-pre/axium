import { appPreferences, serverConfigs } from '@axium/core';
import { $API } from '@axium/core/api';
import { addServerToClient, type ParseFunctions } from '@axium/core/socket';
import type {} from '@axium/core/plugins';
import { UploadConfig, UploadInit, UploadName, UploadSize } from '@axium/core/uploads';
import * as locales from '@james-pre/locales';
import * as z from 'zod';
import * as kt from 'kinotool/tmdb';

const base62 = /^[0-9A-Za-z]+$/;

export const ImageExt = z.literal(['jpg', 'png']);
export const ImageID = z.string().length(27).regex(base62);
export const ImageFile = z.templateLiteral([ImageID, '.', ImageExt]);

export const imagesSizes = {
	backdrop: ['w300', 'w780', 'w1280', 'original'],
	logo: ['w45', 'w92', 'w154', 'w185', 'w300', 'w500', 'original'],
	poster: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
	profile: ['w45', 'w185', 'h632', 'original'],
	still: ['w92', 'w185', 'w300', 'original'],
	all: ['w45', 'w92', 'w154', 'w185', 'w300', 'w342', 'w500', 'w780', 'w1280', 'h632', 'original'],
} as const;

export const ImageType = z.literal(Object.keys(imagesSizes) as Exclude<keyof typeof imagesSizes, 'all'>[]);
export type ImageType = z.infer<typeof ImageType>;

export const ImageSize = z.literal(imagesSizes.all).register(locales.zod, { key: 'kino.config.image_size', prefix: 'kino.image_size' });
export type ImageSize = z.infer<typeof ImageSize>;

export function imageWidth(size: ImageSize): number {
	if (size[0] === 'w') return parseInt(size.slice(1));
	return size == 'original' ? 1e10 : 421;
}

/** All the image sizes share one set of translations, since they are the same vocabulary of TMDB buckets */
const sizeLocale = { prefix: 'kino.image_size' };

export const PosterImageSize = z.literal(imagesSizes.poster).register(locales.zod, { key: 'kino.config.poster_size', ...sizeLocale }),
	BackdropImageSize = z.literal(imagesSizes.backdrop).register(locales.zod, { key: 'kino.config.backdrop_size', ...sizeLocale }),
	LogoImageSize = z.literal(imagesSizes.logo).register(locales.zod, { key: 'kino.config.logo_size', ...sizeLocale }),
	ProfileImageSize = z.literal(imagesSizes.profile).register(locales.zod, { key: 'kino.config.profile_size', ...sizeLocale }),
	StillImageSize = z.literal(imagesSizes.still).register(locales.zod, { key: 'kino.config.still_size', ...sizeLocale });

export const ImageSelection = z.discriminatedUnion('type', [
	z.object({ type: z.literal('poster'), size: PosterImageSize.optional() }),
	z.object({ type: z.literal('backdrop'), size: BackdropImageSize.optional() }),
	z.object({ type: z.literal('logo'), size: LogoImageSize.optional() }),
	z.object({ type: z.literal('profile'), size: ProfileImageSize.optional() }),
	z.object({ type: z.literal('still'), size: StillImageSize.optional() }),
	z.object({ type: z.union([z.undefined(), z.null()]), size: ImageSize.optional() }),
]);

/**
 * How uploads are prepared for playback:
 * original: serve the uploaded file as-is
 * both: keep the original for download and serve a remuxed copy to browsers
 * replace: remux on upload and discard the original
 */
export const RemuxMode = z
	.literal(['original', 'both', 'replace'])
	.register(locales.zod, { key: 'kino.config.remux', prefix: 'kino.remux' });
export type RemuxMode = z.infer<typeof RemuxMode>;

export const ImageCacheMode = z
	.literal(['disabled', 'fallback', 'exact-size', 'quality', 'prefer'])
	.register(locales.zod, { key: 'kino.config.cache_mode', prefix: 'kino.cache_mode' });
export type ImageCacheMode = z.infer<typeof ImageCacheMode>;

export const KinoConfig = z
	.object({
		allow_user_uploads: z.boolean(),
		data_dir: z.string().nonempty(),
		tmdb_api_key: z.string().register(locales.zod, { secret: true }),
		remux: RemuxMode,
		images: z.object({
			cache: z.object({
				/**
				 * disabled: images will not be cached
				 * fallback: only use cached images if TMDB is unavailable. `largest_only` should be used with this option.
				 * exact-size: use cached images when their size is the same as the requested sized
				 * quality: use cached images when their size is at least the requested sized
				 * prefer: always used cached images
				 */
				mode: ImageCacheMode,
				/** Max cache size in MiB, 0=unlimited */
				max_size: z.number().nonnegative(),
				/** The directory to store cached images */
				directory: z.string().nonempty(),
				/**
				 * If set, only the largest size of an image will be cached.
				 * This will decrease cache size but increase network bandwidth
				 */
				largest_only: z.boolean(),
				max_image_sizes: z.object({
					poster: PosterImageSize,
					backdrop: BackdropImageSize,
					logo: LogoImageSize,
					profile: ProfileImageSize,
					still: StillImageSize,
				}),
			}),
			base_url: z.url(),
		}),
		upload: UploadConfig,
		torrent: z.object({
			enabled: z.boolean(),
			/** URLs to search for torrents. Not used yet. */
			sources: z.url().array(),
			/** Whether users who aren't administrators can have the server download any magnet link */
			allow_user_magnets: z.boolean(),
			/** Keep uploading downloaded torrents */
			seed: z.boolean(),
		}),
	})
	.refine(config => !config.torrent.seed || config.remux != 'replace', {
		error: 'Seeding needs the original file, which remux "replace" discards',
		path: ['torrent', 'seed'],
	})
	.register(locales.zod, { prefix: 'kino.config' });
export interface KinoConfig extends z.infer<typeof KinoConfig> {}

declare module '@axium/core/plugins' {
	export interface $PluginConfigs {
		'@axium/kino': KinoConfig;
	}
}

serverConfigs.set('@axium/kino', KinoConfig);

export const KinoMovieUploadInit = z.object({
	...UploadInit.shape,
	id: z.int().positive().nullish(),
});
export interface KinoMovieUploadInit extends z.infer<typeof KinoMovieUploadInit> {}

export const KinoMovieUploadResult = z.object({
	/** Maximum size in MiB per transfer/request */
	max_transfer_size: z.int().positive(),
	movie: kt.Movie,
	token: z.base64url(),
});
export type KinoMovieUploadResult = z.infer<typeof KinoMovieUploadResult>;

export const KinoTvUploadInit = z.object({
	...UploadInit.shape,
	season: z.int().nonnegative(),
	episode: z.int().positive(),
});
export interface KinoTvUploadInit extends z.infer<typeof KinoTvUploadInit> {}

export const KinoTvUploadResult = z.object({
	/** Maximum size in MiB per transfer/request */
	max_transfer_size: z.int().positive(),
	episode: kt.Episode,
	token: z.base64url(),
});
export interface KinoTvUploadResult extends z.infer<typeof KinoTvUploadResult> {}

export const KinoSearchQuery = z.object({
	query: z.string().min(1),
	type: z.literal(['movie', 'tv']).optional(),
});
export interface KinoSearchQuery extends z.infer<typeof KinoSearchQuery> {}

export const KinoSearchResults = z.union([kt.Movie.extend({ type: z.literal('movie') }), kt.Tv.extend({ type: z.literal('tv') })]).array();
export type KinoSearchResults = z.infer<typeof KinoSearchResults>;

/** A movie or show the user opened from the search results */
export const KinoSearchPick = z.object({
	type: z.literal(['movie', 'tv']),
	id: z.int().positive(),
});
export interface KinoSearchPick extends z.infer<typeof KinoSearchPick> {}

/** How far through a movie or episode a user is, in seconds */
export const KinoProgress = z.object({
	position: z.number().nonnegative().default(0),
	/** Total runtime, so progress can be shown without loading the file */
	duration: z.number().positive().nullish(),
});
export interface KinoProgress extends z.infer<typeof KinoProgress> {}

/** Fraction of the way through an item, or null when the runtime isn't known yet */
export function viewProgress(view?: Partial<KinoProgress> | null): number | null {
	if (!view?.duration || !view.position) return null;
	return Math.min(Math.max(view.position / view.duration, 0), 1);
}

/** Information about the file backing a movie or episode. `null` when nothing has been uploaded yet. */
export const KinoUpload = z.object({
	uploadedAt: z.coerce.date(),
	name: UploadName.nullish(),
	size: UploadSize,
	type: z.string(),
});
export interface KinoUpload extends z.infer<typeof KinoUpload> {}

export const KinoMovie = kt.Movie.extend({ upload: KinoUpload.nullish() });
export interface KinoMovie extends z.infer<typeof KinoMovie> {}

export const KinoEpisode = kt.Episode.extend({
	upload: KinoUpload.nullish(),
	/** How far the requesting user got through this episode, if they have watched it */
	progress: KinoProgress.nullish(),
});
export interface KinoEpisode extends z.infer<typeof KinoEpisode> {}

export const KinoSeason = kt.Season.extend({ episodes: KinoEpisode.array().optional() });
export interface KinoSeason extends z.infer<typeof KinoSeason> {}

/**
 * Narrows the recently watched list. Every field is optional; leaving one out means it isn't filtered on.
 */
export const KinoViewFilter = z.object({
	/** How many items to return, most recent first */
	limit: z.int().positive().optional(),
	/** Only movies, or only TV */
	type: z.literal(['movie', 'tv']).optional(),
	/** A single movie or show */
	id: z.int().positive().optional(),
	/** A single season, which only means anything alongside `id` */
	season: z.int().nonnegative().optional(),
});
export interface KinoViewFilter extends z.infer<typeof KinoViewFilter> {}

/** The containers kino accepts, and the MIME type each is served as */
export const mediaTypes = {
	'.mkv': 'video/x-matroska',
	'.mp4': 'video/mp4',
} as const;

export type MediaExt = keyof typeof mediaTypes;

export const mediaExtensions = Object.keys(mediaTypes) as MediaExt[];

/** The extension an upload of `type` should be stored with, or null when the type isn't supported */
export function extensionForType(type: string): MediaExt | null {
	return mediaExtensions.find(ext => mediaTypes[ext] == type) ?? null;
}

/** `accept` for a media file picker, listing both MIME types and extensions */
export const mediaAccept = Object.entries(mediaTypes)
	.flatMap(([ext, type]) => [type, ext])
	.join(',');

/** Which movie or episode was watched, and how far through it the user is */
export const KinoViewInit = z.discriminatedUnion('type', [
	z.object({ type: z.literal('movie'), id: z.int().positive(), ...KinoProgress.shape }),
	z.object({
		type: z.literal('tv'),
		id: z.int().positive(),
		season: z.int().nonnegative(),
		episode: z.int().positive(),
		...KinoProgress.shape,
	}),
]);
export type KinoViewInit = z.infer<typeof KinoViewInit>;

/** Something that was watched at a time, which can be in the past when the viewer was offline */
export const KinoTimedView = KinoViewInit.and(z.object({ viewedAt: z.coerce.date() }));
export type KinoTimedView = z.infer<typeof KinoTimedView>;

/**
 * Identifies a movie or episode without the progress fields.
 * `Omit` is distributed over the union, since applying it directly would collapse to the shared keys.
 */
export type KinoViewTarget = KinoViewInit extends infer T ? (T extends object ? Omit<T, keyof KinoProgress> : never) : never;

/**
 * A recently watched item, built from already-cached metadata so the list never has to hit TMDB.
 * TV entries carry both the show (for artwork) and the episode that was watched.
 */
export const KinoView = z.discriminatedUnion('type', [
	z.object({ type: z.literal('movie'), viewedAt: z.coerce.date(), ...KinoProgress.shape, movie: KinoMovie }),
	z.object({
		type: z.literal('tv'),
		viewedAt: z.coerce.date(),
		...KinoProgress.shape,
		show: kt.Tv,
		episode: KinoEpisode,
	}),
]);
export type KinoView = z.infer<typeof KinoView>;

/** What a download adds to the library */
export const KinoDownloadTarget = z.discriminatedUnion('type', [
	z.object({ type: z.literal('movie'), id: z.int().positive() }),
	/** Every episode of a season, from a torrent with a media file for each */
	z.object({ type: z.literal('season'), id: z.int().positive(), season: z.int().nonnegative() }),
	z.object({ type: z.literal('episode'), id: z.int().positive(), season: z.int().nonnegative(), episode: z.int().positive() }),
]);
export type KinoDownloadTarget = z.infer<typeof KinoDownloadTarget>;

/** A single movie or episode */
export const KinoMediaTarget = z.discriminatedUnion('type', [KinoDownloadTarget.options[0], KinoDownloadTarget.options[2]]);
export type KinoMediaTarget = z.infer<typeof KinoMediaTarget>;

/** A file that couldn't be remuxed for playback */
export const KinoFailedRemux = z.object({
	target: KinoMediaTarget,
	error: z.string().nullable(),
});
export interface KinoFailedRemux extends z.infer<typeof KinoFailedRemux> {}

/** Subtitles of a movie or episode, either from its file or added by a user */
export const KinoSubtitles = z.object({
	id: z.uuid(),
	/** Who added them, or null when they came with the file */
	userId: z.uuid().nullable(),
	/** As a BCP 47 tag, or null when it isn't known */
	language: z.string().nullable(),
	title: z.string().nullable(),
	/** Whether they only translate what is said in other languages */
	forced: z.boolean(),
	/** Whether they describe sounds for people who can't hear them */
	hearing_impaired: z.boolean(),
	/** Whether they can be shown, which isn't possible when they are pictures */
	available: z.boolean(),
});
export interface KinoSubtitles extends z.infer<typeof KinoSubtitles> {}

/** A sound track in a movie or episode's playback file, in the file's order */
export const KinoAudioTrack = z.object({
	/** As a BCP 47 tag, or null when it isn't known */
	language: z.string().nullable(),
	title: z.string().nullable(),
});
export interface KinoAudioTrack extends z.infer<typeof KinoAudioTrack> {}

export const KinoSubtitlesInit = z.object({
	target: KinoMediaTarget,
	/** The contents of a SubRip or WebVTT file */
	content: z.string().nonempty().max(5_000_000),
	language: z.string().refine(tag => {
		try {
			return !!Intl.getCanonicalLocales(tag).length;
		} catch {
			return false;
		}
	}, 'Invalid language'),
	title: z.string().max(200).nullable().default(null),
	forced: z.boolean().default(false),
	hearing_impaired: z.boolean().default(false),
});
export interface KinoSubtitlesInit extends z.input<typeof KinoSubtitlesInit> {}

export const KinoPreferences = z
	.object({
		/** The language of the subtitles last chosen, or null for none */
		subtitles: z.string().nullable().default(null),
		/** Whether the subtitles last chosen describe sounds */
		hearing_impaired: z.boolean().default(false),
	})
	.register(locales.zod, { prefix: 'kino.preferences' });
export interface KinoPreferences extends z.infer<typeof KinoPreferences> {}

appPreferences.set('kino', KinoPreferences);

declare module '@axium/core/apps' {
	interface $AppPreferences {
		kino: typeof KinoPreferences;
	}
}

/** What can be kept on a device */
export const KinoOfflineTarget = z.discriminatedUnion('type', [
	...KinoDownloadTarget.options,
	z.object({ type: z.literal('show'), id: z.int().positive() }),
]);
export type KinoOfflineTarget = z.infer<typeof KinoOfflineTarget>;

/** Whether two targets include any of the same movie or episodes */
export function targetsOverlap(a: KinoDownloadTarget, b: KinoDownloadTarget): boolean {
	if (a.id != b.id || (a.type == 'movie') != (b.type == 'movie')) return false;
	if (a.type == 'movie' || b.type == 'movie') return true;
	if (a.season != b.season) return false;
	return a.type == 'season' || b.type == 'season' || a.episode == b.episode;
}

export const KinoDownloadInit = z.object({
	target: KinoDownloadTarget,
	magnet: z.string().startsWith('magnet:?'),
});
export interface KinoDownloadInit extends z.infer<typeof KinoDownloadInit> {}

/**
 * metadata: fetching the torrent's file list from peers
 * selecting: waiting for the user to pick which media file to download
 * checking: verifying data already on disk
 * importing: moving the downloaded files into the library
 */
export const KinoDownloadState = z.literal(['metadata', 'selecting', 'checking', 'downloading', 'importing', 'seeding', 'failed']);
export type KinoDownloadState = z.infer<typeof KinoDownloadState>;

/** A media file in a torrent that the user can pick */
export const KinoDownloadChoice = z.object({
	index: z.int().nonnegative(),
	path: z.string(),
	/** In bytes */
	size: z.number().nonnegative(),
});
export interface KinoDownloadChoice extends z.infer<typeof KinoDownloadChoice> {}

export const KinoDownload = z.object({
	hash: z.string(),
	userId: z.uuid(),
	target: KinoDownloadTarget,
	/** The torrent's name, once its metadata is available */
	name: z.string().nullable(),
	state: KinoDownloadState,
	/** From 0 to 1 */
	progress: z.number(),
	/** Size of the files being downloaded, in bytes */
	size: z.number(),
	/** In bytes */
	downloaded: z.number(),
	/** In bytes per second */
	downloadRate: z.number(),
	/** In bytes per second */
	uploadRate: z.number(),
	/** Estimated time until the download is complete, in seconds */
	remaining: z.number().nullable(),
	peers: z.int(),
	error: z.string().nullable(),
	/** The files to pick from while `selecting` */
	choices: KinoDownloadChoice.array().nullable(),
	createdAt: z.coerce.date(),
});
export interface KinoDownload extends z.infer<typeof KinoDownload> {}

export const KinoDownloadSelect = z.object({ index: z.int().nonnegative() });
export interface KinoDownloadSelect extends z.infer<typeof KinoDownloadSelect> {}

/** How the requesting user can add to the library */
export const KinoAddOptions = z.object({
	upload: z.boolean(),
	/** Whether torrents are downloaded at all, even if this user can't start one */
	downloads: z.boolean(),
	magnet: z.boolean(),
});
export interface KinoAddOptions extends z.infer<typeof KinoAddOptions> {}

/** A movie or show, and how much space its files take up */
export const KinoStatsItem = z.object({
	type: z.literal(['movie', 'tv']),
	id: z.int().positive(),
	name: z.string(),
	poster_path: z.string().nullish(),
	/** In bytes */
	size: z.number(),
});
export interface KinoStatsItem extends z.infer<typeof KinoStatsItem> {}

export const KinoStats = z.object({
	counts: z.object({
		movies: z.int().nonnegative(),
		/** TV shows with at least one uploaded episode */
		shows: z.int().nonnegative(),
		episodes: z.int().nonnegative(),
	}),
	/** Space taken by the library's files in bytes, including remuxed copies */
	size: z.object({ movies: z.number(), tv: z.number() }),
	/** The image cache's size and limit in bytes. The limit is null when the cache is unlimited. */
	images: z.object({ size: z.number(), limit: z.number().nullable() }),
	/** Null when downloads are disabled */
	downloads: z.object({ active: z.int().nonnegative(), seeding: z.int().nonnegative() }).nullable(),
	/** How many movies and episodes the requesting user has watched */
	watched: z.object({ movies: z.int().nonnegative(), episodes: z.int().nonnegative() }),
	/** The titles taking up the most space, largest first */
	largest: KinoStatsItem.array(),
});
export interface KinoStats extends z.infer<typeof KinoStats> {}

const KinoAPI = {
	kino: {
		OPTIONS: KinoAddOptions,
	},
	'kino/downloads': {
		GET: KinoDownload.array(),
		PUT: [KinoDownloadInit, KinoDownload],
	},
	'kino/downloads/:hash': {
		/** Cancels the download, or stops seeding it */
		DELETE: KinoDownload,
	},
	'kino/downloads/:hash/select': {
		POST: [KinoDownloadSelect, KinoDownload],
	},
	'kino/audio': {
		GET: [KinoMediaTarget, KinoAudioTrack.array()],
	},
	'kino/subtitles': {
		GET: [KinoMediaTarget, KinoSubtitles.array()],
		/** Adds a subtitle file for everyone */
		PUT: [KinoSubtitlesInit, KinoSubtitles],
	},
	'kino/subtitles/:id': {
		/** Only for whoever added them and administrators */
		DELETE: z.object({}),
	},
	'kino/remux': {
		/** Lists failed remuxes. Administrators only. */
		GET: KinoFailedRemux.array(),
		/** Tries a failed remux again. Administrators only. */
		POST: [KinoMediaTarget, z.object({})],
	},
	'kino/movies': {
		GET: KinoMovie.array(),
	},
	'kino/movies/upload': {
		PUT: [KinoMovieUploadInit, KinoMovieUploadResult],
	},
	'kino/movies/:id': {
		GET: KinoMovie,
		/** Removes the upload and its files. Administrators only. */
		DELETE: KinoUpload,
	},
	'kino/views': {
		GET: [KinoViewFilter, KinoView.array()],
		/** `viewedAt` defaults to now, and older views than the one the server has are ignored */
		PUT: [KinoViewInit.and(z.object({ viewedAt: z.coerce.date().optional() })), KinoView],
	},
	'kino/tv': {
		GET: kt.Tv.array(),
	},
	'kino/tv/:id': {
		GET: kt.Tv,
	},
	'kino/tv/:id/season/:season': {
		GET: KinoSeason,
	},
	'kino/tv/:id/season/:season/episode/:episode': {
		GET: KinoEpisode,
		/** Removes the upload and its files. Administrators only. */
		DELETE: KinoUpload,
	},
	'kino/tv/:id/upload': {
		PUT: [KinoTvUploadInit, KinoTvUploadResult],
	},
	'kino/search': {
		POST: [KinoSearchQuery, KinoSearchResults],
	},
	'kino/search/recent': {
		/** What the user recently opened from search, most recent first */
		GET: KinoSearchResults,
		PUT: [KinoSearchPick, z.object({})],
	},
	'kino/stats': {
		GET: KinoStats,
	},
} as const;

type KinoAPI = typeof KinoAPI;

declare module '@axium/core/api' {
	export interface $API extends KinoAPI {}
}

Object.assign($API, KinoAPI);

const KinoServerToClient = {
	'kino.download.update': [KinoDownload],
	'kino.download.remove': [z.string()],
} as const;

declare module '@axium/core/socket' {
	export interface ServerToClient extends ParseFunctions<typeof KinoServerToClient> {}
}

addServerToClient(KinoServerToClient);
