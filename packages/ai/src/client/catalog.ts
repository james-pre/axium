import { config as clientConfig } from '@axium/client/cli/config';
import { fetchAPI } from '@axium/client/requests';
import * as io from 'ioium/node';
import type * as ai from '../common.js';
import * as llama from '../node/llama.js';
import * as models from '../node/models.js';
import * as local from './local.js';

/** The models the proxy can reach */
export interface Catalog {
	device: ai.Model[];
	deviceRoles: ai.Roles;
	/** Missing when not logged in, or before the server has been reached */
	server?: Pick<ai.Models, 'models' | 'roles'>;
}

let current: Catalog = { device: [], deviceRoles: local.getRoles() };

/** The catalog as of the last {@link refresh} */
export function get(): Catalog {
	return current;
}

/** Lists the device's and the server's models again, keeping the server's last list when it can't be reached */
export async function refresh(): Promise<Catalog> {
	const [device, server] = await Promise.all([
		llama.isRunning()
			? models.list().catch(error => {
					io.debug('AI: could not list the device’s models:', io.errorText(error));
					return current.device;
				})
			: [],
		clientConfig.token
			? fetchAPI('GET', 'ai/models').then(
					({ models, roles }) => ({ models, roles }),
					error => {
						io.debug('AI: could not get the server’s models:', io.errorText(error));
						return current.server;
					}
				)
			: undefined,
	]);

	current = { device, deviceRoles: local.getRoles(), server };
	return current;
}
