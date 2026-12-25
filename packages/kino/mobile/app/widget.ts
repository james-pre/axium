import { imageURL, isResumable, releaseYear } from '@axium/kino/client';
import { viewProgress, type KinoView } from '@axium/kino/common';
import { readJSON, writeJSON } from '@axium/mobile/files';
import { saveImage } from '@axium/mobile/images';
import { defineWidget, listViews, updateSoon } from '@axium/mobile/widgets';
import { text } from '@james-pre/locales';
import { knownFolders, path } from '@nativescript/core';

/** Something to go on watching, as it is shown in the widget */
interface RecentItem {
	title: string;
	detail: string;
	progress: number | null;
	url: string;
	/** Where the poster is saved */
	picture: string | null;
}

interface SavedItems {
	userId: string;
	items: RecentItem[];
}

const maxItems = 10;

const savedPath = path.join(knownFolders.documents().path, 'recent.json');

async function recentItem(view: KinoView): Promise<RecentItem> {
	const isMovie = view.type == 'movie';
	const media = isMovie ? view.movie : view.show;
	const poster = imageURL(media.poster_path, 'poster', 'w154');
	const picture = poster ? await saveImage(poster).catch(() => null) : null;
	const progress = isResumable(view) ? viewProgress(view) : null;

	if (isMovie) {
		const { id, title, release_date } = view.movie;
		return { title, detail: releaseYear(release_date), progress, url: `/movies/${id}/watch`, picture };
	}

	const { season_number: season, episode_number: episode, name } = view.episode;
	return {
		title: view.show.name,
		detail: `${text('kino.episode_code', { season, episode })} ${name}`,
		progress,
		url: `/tv/${view.show.id}/${season}/${episode}/watch`,
		picture,
	};
}

/** Saves what was watched last for the widget. */
export async function saveRecent(userId: string, views: KinoView[]): Promise<void> {
	const items = await Promise.all(views.slice(0, maxItems).map(recentItem));
	writeJSON(savedPath, { userId, items } satisfies SavedItems);
	updateSoon();
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	render(widget) {
		const saved = readJSON(savedPath) as SavedItems | null;
		const items = saved?.userId == widget.account.userId ? saved.items : [];
		return listViews(widget, {
			title: text('kino.mobile.continue_watching'),
			url: '/kino',
			rows: items.map(item => ({ key: item.url, ...item, detailLines: 2 })),
			empty: text('kino.mobile.nothing_watched'),
		});
	},
});
