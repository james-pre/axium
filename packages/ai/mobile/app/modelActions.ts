import type { Model } from '@axium/ai/common';
import { fetchAPI } from '@axium/client/requests';
import type { IconData } from '@axium/mobile/icons';
import eject from '@axium/mobile/icons/eject';
import pause from '@axium/mobile/icons/pause';
import play from '@axium/mobile/icons/play';
import trash from '@axium/mobile/icons/trash';
import upload from '@axium/mobile/icons/upload';
import { confirmAction, toast, type MenuItem } from '@axium/mobile/ui';
import { text } from '@james-pre/locales';

type Action = 'load' | 'unload' | 'pause' | 'resume';

const actions: Partial<Record<Model['status'], Action>> = {
	downloading: 'pause',
	incomplete: 'resume',
	loaded: 'unload',
	sleeping: 'unload',
	loading: 'unload',
	unloaded: 'load',
};

const icons: Record<Action, IconData> = { load: upload, unload: eject, pause, resume: play };

/** What administrators can do with a model, for use in menus */
export function modelActions(model: Model, ondelete?: () => void): (MenuItem | false)[] {
	const action = actions[model.status];
	return [
		!!action && {
			icon: icons[action],
			text: text(`ai.action.${action}`),
			action: () => fetchAPI('POST', 'ai/models/:id', { action }, model.id),
		},
		{
			icon: trash,
			text: text('generic.delete'),
			danger: true,
			async action() {
				const question = `${text('ai.delete_title', { name: model.name })}\n\n${text('ai.delete_body')}`;
				if (!(await confirmAction(question, text('generic.delete')))) return;
				await fetchAPI('DELETE', 'ai/models/:id', {}, model.id);
				toast(text('ai.model_deleted', { name: model.name }));
				ondelete?.();
			},
		},
	];
}
