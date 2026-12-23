import { database, type Schema } from '@axium/server/database';
import * as jobs from '@axium/server/jobs';
import * as io from 'ioium/node';
import * as kt from 'kinotool';
import { sql, type ExpressionBuilder, type Transaction } from 'kysely';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as z from 'zod';
import { KinoMediaTarget, type KinoAudioTrack, type KinoSubtitles, type KinoSubtitlesInit } from '../common.js';
import { runFFmpeg } from './ffmpeg.js';
import { mediaPath, resolveMedia, targetKey } from './media.js';

/** Subtitles that are text, so they can be converted */
const textCodecs = ['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];

/** Lines that are only a sound or music, which are written for people who can't hear them */
const soundLine = /^(<[^>]+>|[-–\s])*[[(♪]/;

/** How much of a track has to be sounds for it to be meant for people who can't hear them */
const soundShare = 0.05;

/** How few lines a track can have compared to others in its language before it only translates foreign parts */
const forcedShare = 0.25;

export function subtitlesPath(target: KinoMediaTarget, id: string): string {
	return `${mediaPath(target)}.${id}.vtt`;
}

function whereTarget(target: KinoMediaTarget) {
	const { season_number, episode_number } = columnsOf(target);
	return (eb: ExpressionBuilder<Schema, 'kino_subtitles'>) =>
		eb.and([
			eb('type', '=', target.type),
			eb('mediaId', '=', target.id),
			eb('season_number', 'is not distinct from', season_number),
			eb('episode_number', 'is not distinct from', episode_number),
		]);
}

function columnsOf(target: KinoMediaTarget) {
	return {
		type: target.type,
		mediaId: target.id,
		season_number: target.type == 'episode' ? target.season : null,
		episode_number: target.type == 'episode' ? target.episode : null,
	};
}

/** @returns the language as a BCP 47 tag, such as `en` for `eng` */
function languageOf(tag?: string): string | null {
	if (!tag || tag == 'und') return null;
	try {
		return Intl.getCanonicalLocales(tag)[0] ?? null;
	} catch {
		return null;
	}
}

/** Counts a WebVTT file's lines, and how many of them are only a sound. */
function countLines(path: string): { lines: number; sounds: number } {
	const cues = readFileSync(path, 'utf8')
		.split(/\r?\n\r?\n/)
		.filter(block => block.includes('-->'));
	const texts = cues.map(cue => cue.slice(cue.indexOf('\n', cue.indexOf('-->')) + 1));
	return { lines: cues.length, sounds: texts.filter(line => soundLine.test(line)).length };
}

async function findUpload(target: KinoMediaTarget): Promise<{ subtitlesSaved: boolean } | undefined> {
	if (target.type == 'movie')
		return await database.selectFrom('kino_movie_uploads').select('subtitlesSaved').where('id', '=', target.id).executeTakeFirst();
	return await database
		.selectFrom('kino_tv_uploads')
		.select('subtitlesSaved')
		.where(eb => eb.and({ id: target.id, season_number: target.season, episode_number: target.episode }))
		.executeTakeFirst();
}

export async function isUploaded(target: KinoMediaTarget): Promise<boolean> {
	return !!(await findUpload(target));
}

/** Whether a title's subtitles were saved, so its original can be deleted without losing them */
export async function areSaved(target: KinoMediaTarget): Promise<boolean> {
	return !!(await findUpload(target))?.subtitlesSaved;
}

/** @returns whether the upload still exists, which it then does until the transaction ends */
async function setSaved(target: KinoMediaTarget, transaction: Transaction<Schema>): Promise<boolean> {
	const { numUpdatedRows } =
		target.type == 'movie'
			? await transaction
					.updateTable('kino_movie_uploads')
					.set({ subtitlesSaved: true })
					.where('id', '=', target.id)
					.executeTakeFirst()
			: await transaction
					.updateTable('kino_tv_uploads')
					.set({ subtitlesSaved: true })
					.where(eb => eb.and({ id: target.id, season_number: target.season, episode_number: target.episode }))
					.executeTakeFirst();
	return !!numUpdatedRows;
}

/** Saves the text subtitles inside a title's file next to it, and lists those that can't be converted. */
export async function save(target: KinoMediaTarget, signal: AbortSignal): Promise<void> {
	const media = resolveMedia(mediaPath(target), true);
	if (!media) return;

	// ffprobe leaves out the region, which tells apart tracks such as European and Brazilian Portuguese
	const regional = media.ext == '.mkv' ? kt.mkv.getInfo(media.path).tracks : [];

	const found = kt
		.probeStreams(media.path)
		.filter(stream => stream.codec_type == 'subtitle')
		.map(stream => ({ stream, id: randomUUID(), isText: textCodecs.includes(stream.codec_name ?? '') }));

	const converted = found.filter(({ isText }) => isText).map(({ stream, id }) => ({ stream, path: subtitlesPath(target, id) }));

	try {
		if (converted.length)
			await runFFmpeg(
				['-y', '-i', media.path, ...converted.flatMap(({ stream, path }) => ['-map', `0:${stream.index}`, '-f', 'webvtt', path])],
				signal
			);

		const tracks = found.map(({ stream, id, isText }) => ({
			id,
			isText,
			language: languageOf(regional.find(track => track.id == stream.index)?.properties.language_ietf ?? stream.tags?.language),
			title: stream.tags?.title ?? '',
			disposition: stream.disposition as typeof stream.disposition & { hearing_impaired?: number },
			...(isText ? countLines(subtitlesPath(target, id)) : { lines: 0, sounds: 0 }),
		}));

		const rows = tracks
			.filter(({ isText, lines }) => !isText || lines)
			.map(({ id, isText, language, title, disposition, lines, sounds }, position) => {
				const longest = Math.max(...tracks.filter(other => other.language === language).map(other => other.lines));
				return {
					...columnsOf(target),
					id,
					language,
					title: title || null,
					forced: !!disposition?.forced || /forced/i.test(title) || (isText && lines < longest * forcedShare),
					hearing_impaired:
						!!disposition?.hearing_impaired || /\bSDH\b|\bCC\b/i.test(title) || (isText && sounds > lines * soundShare),
					available: isText,
					position,
				};
			});

		const replaced = await database.transaction().execute(async transaction => {
			if (!(await setSaved(target, transaction))) throw new Error('The upload was deleted');
			const removed = await transaction
				.deleteFrom('kino_subtitles')
				.where(whereTarget(target))
				.where('userId', 'is', null)
				.returning('id')
				.execute();
			if (rows.length) await transaction.insertInto('kino_subtitles').values(rows).execute();
			return removed;
		});

		for (const { id } of replaced) rmSync(subtitlesPath(target, id), { force: true });

		const kept = new Set(rows.map(({ id }) => id));
		for (const { id } of found) if (!kept.has(id)) rmSync(subtitlesPath(target, id), { force: true });

		if (rows.length) io.info(`Kino: found ${rows.length} subtitles in`, media.path);
	} catch (error) {
		for (const { path } of converted) rmSync(path, { force: true });
		throw error;
	}
}

/** The sound tracks of the file that is played */
export function listAudio(target: KinoMediaTarget): KinoAudioTrack[] {
	const media = resolveMedia(mediaPath(target));
	if (!media) return [];

	return kt
		.probeStreams(media.path)
		.filter(stream => stream.codec_type == 'audio')
		.map(({ tags }) => ({
			language: languageOf(tags?.language),
			// MP4 has no titles, and names tracks after what wrote them by default
			title: tags?.title ?? (tags?.handler_name == 'SoundHandler' ? null : (tags?.handler_name ?? null)),
		}));
}

/** Goes through titles that were added before subtitles were saved */
const saveExisting = jobs.define('kino.subtitles', {
	input: z.object({ target: KinoMediaTarget }),
	concurrency: 1,
	async run({ target }, { signal }) {
		if (!(await areSaved(target))) await save(target, signal);
	},
});

export async function saveMissing(): Promise<void> {
	const [movies, episodes] = await Promise.all([
		database.selectFrom('kino_movie_uploads').select('id').where('subtitlesSaved', '=', false).execute(),
		database
			.selectFrom('kino_tv_uploads')
			.select(['id', 'season_number as season', 'episode_number as episode'])
			.where('subtitlesSaved', '=', false)
			.execute(),
	]);

	const targets: KinoMediaTarget[] = [
		...movies.map(({ id }) => ({ type: 'movie' as const, id })),
		...episodes.map(episode => ({ type: 'episode' as const, ...episode })),
	];

	for (const target of targets) await saveExisting.enqueue({ target }, { key: targetKey(target) });
}

const columns = ['id', 'userId', 'language', 'title', 'forced', 'hearing_impaired', 'available'] as const satisfies (keyof KinoSubtitles)[];

export async function list(target: KinoMediaTarget): Promise<KinoSubtitles[]> {
	return await database.selectFrom('kino_subtitles').select(columns).where(whereTarget(target)).orderBy('position').execute();
}

/** Adds subtitles from a file, which fails when it has no lines. */
export async function add(
	{ target, content, language, title, forced, hearing_impaired }: KinoSubtitlesInit,
	userId: string
): Promise<KinoSubtitles> {
	const id = randomUUID();
	const path = subtitlesPath(target, id);
	const source = path + '.part';

	try {
		writeFileSync(source, content);
		await runFFmpeg(['-y', '-f', content.trimStart().startsWith('WEBVTT') ? 'webvtt' : 'srt', '-i', source, '-f', 'webvtt', path]);
		if (!countLines(path).lines) throw new Error('The file has no subtitles');

		return await database
			.insertInto('kino_subtitles')
			.values(eb => ({
				...columnsOf(target),
				id,
				userId,
				language,
				title,
				forced,
				hearing_impaired,
				available: true,
				position: eb
					.selectFrom('kino_subtitles')
					.select(sql<number>`coalesce(max(position), -1) + 1`.as('next'))
					.where(whereTarget(target)),
			}))
			.returning(columns)
			.executeTakeFirstOrThrow();
	} catch (error) {
		rmSync(path, { force: true });
		throw error;
	} finally {
		rmSync(source, { force: true });
	}
}

/** The title that subtitles are for, along with who added them */
export async function find(id: string): Promise<{ target: KinoMediaTarget; userId: string | null; available: boolean } | null> {
	const row = await database.selectFrom('kino_subtitles').selectAll().where('id', '=', id).executeTakeFirst();
	if (!row) return null;
	const { type, mediaId, season_number: season, episode_number: episode, userId, available } = row;
	return { target: KinoMediaTarget.parse({ type, id: mediaId, season, episode }), userId, available };
}

export async function remove(id: string, target: KinoMediaTarget): Promise<void> {
	await database.deleteFrom('kino_subtitles').where('id', '=', id).execute();
	rmSync(subtitlesPath(target, id), { force: true });
}

/** Removes all of a title's subtitles, for when its upload is deleted. */
export async function removeAll(target: KinoMediaTarget): Promise<void> {
	await saveExisting.cancel(targetKey(target));
	const removed = await database.deleteFrom('kino_subtitles').where(whereTarget(target)).returning('id').execute();
	for (const { id } of removed) rmSync(subtitlesPath(target, id), { force: true });
}
