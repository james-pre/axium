import * as ai from '@axium/ai/common';
import { newAction } from '@axium/mobile/intents';
import { launchIntent } from '@axium/mobile/notifications';
import { defineWidget, remoteViews, setClick, setText, setTint, setVisible } from '@axium/mobile/widgets';
import { text } from '@james-pre/locales';
import { savedSetup } from './saved';

/** The width a widget needs for its text, in device-independent pixels */
const textWidth = 130;

/** Whether the server could listen and speak when the app was last used */
function hasVoice(): boolean {
	const { models, roles } = savedSetup()?.models ?? {};
	return !!models && !!roles && !!ai.resolveRole(models, roles, 'stt') && !!ai.resolveRole(models, roles, 'tts');
}

defineWidget({
	provider: 'app.axium.WidgetProvider',
	render({ colors, width }) {
		const views = remoteViews('ask');
		const ask = launchIntent('/ai').setAction(newAction);

		setTint(views, 'background', colors.background);
		setTint(views, 'icon', colors.strong);
		setText(views, 'ask', width < textWidth ? null : text('ai.mobile.ask'), colors.subtle);
		setClick(views, 'bar', ask);

		const voice = hasVoice();
		setVisible(views, 'voice', voice);
		if (voice) {
			setTint(views, 'voice_background', colors.button);
			setTint(views, 'voice_icon', colors.strong);
			setClick(views, 'voice', launchIntent('/ai').setAction(newAction).putExtra('voice', true));
		}
		return views;
	},
});
