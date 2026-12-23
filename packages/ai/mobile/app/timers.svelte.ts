import { Timers } from '@axium/ai/client/timers';
import { Timer, timerNotification, timerTag } from '@axium/ai/common';
import { fetchAPI } from '@axium/client/requests';
import { filterNotifications, notificationManager, ringForTag } from '@axium/mobile/notifications';
import { askForNotifications, provideReminders, scheduleReminders, type Reminders } from '@axium/mobile/reminders';
import { text } from '@james-pre/locales';
import { ApplicationSettings, Utils } from '@nativescript/core';
import { SvelteMap } from 'svelte/reactivity';
import { conversationSync } from './sync';

/** Running timers, by ID */
export const running = new SvelteMap<string, Timer>();

/** Timers that ended while the app was open and haven't been dismissed, by ID */
export const finished = new SvelteMap<string, Timer>();

const savedKey = 'ai.timers';

/** How long after it ends a timer's notification can still be shown */
const lateness = Temporal.Duration.from({ minutes: 15 });

function savedTimers(): Timer[] {
	try {
		return Timer.array().parse(JSON.parse(ApplicationSettings.getString(savedKey, '[]')));
	} catch {
		return [];
	}
}

/** Saves the running timers, keeping ones that just ended since the server no longer has them. */
function saveTimers(timers: Timer[]): Timer[] {
	const now = Temporal.Now.instant();
	const oldest = now.subtract(lateness);
	const ended = savedTimers().filter(
		({ id, ends }) => +ends <= now.epochMilliseconds && +ends > oldest.epochMilliseconds && !timers.some(timer => timer.id == id)
	);
	const saved = [...ended, ...timers];
	ApplicationSettings.setString(savedKey, JSON.stringify(saved));
	return saved;
}

function timerReminders(timers: Timer[]): Reminders {
	return Object.fromEntries(timers.map(timer => [timer.id, { time: +timer.ends, notification: timerNotification(timer) }]));
}

let player: android.media.MediaPlayer | null = null;
let silence: ReturnType<typeof setTimeout> | undefined;

/** How long the alarm sounds before stopping on its own */
const ringDuration = Temporal.Duration.from({ seconds: 30 });

function stopRinging(): void {
	clearTimeout(silence);
	player?.release();
	player = null;
}

function ring(): void {
	if (player) return;
	const { AudioAttributes, MediaPlayer, RingtoneManager } = android.media;
	const sound =
		RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?? RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
	if (!sound) return;

	try {
		player = new MediaPlayer();
		player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
		player.setDataSource(Utils.android.getApplicationContext(), sound);
		player.setLooping(true);
		player.prepare();
		player.start();
		silence = setTimeout(stopRinging, ringDuration.total('milliseconds'));
	} catch (error) {
		console.warn('Could not play the alarm sound:', error);
		stopRinging();
	}
}

/** IDs of timers whose end was shown in the app, which need no notification */
const announced = new Set<string>();

const timers = new Timers({
	running,
	finished,
	onfinish() {
		for (const id of finished.keys()) {
			announced.add(id);
			notificationManager().cancel(timerTag + id, 0);
		}
		ring();
	},
	ondismiss: stopRinging,
	onchange(current) {
		if (scheduleReminders(timerReminders(saveTimers(current)))) void askForNotifications();
	},
});

export default timers;

filterNotifications(({ tag }) => !tag?.startsWith(timerTag) || !announced.has(tag.slice(timerTag.length)));

ringForTag(timerTag, () => text('ai.timer.list'));

provideReminders({
	async pull(account) {
		saveTimers(await fetchAPI('GET', 'users/:id/ai/timers', {}, account.userId));
		return conversationSync(account);
	},
	find: () => timerReminders(savedTimers()),
});
