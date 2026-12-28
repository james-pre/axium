import { bindColumns, type WithColumns } from '@axium/server/db/columns';
import type { FromFile as FromSchemaFile } from '@axium/server/db/schema';
import type schema from '../../db.json';
import { SystemType } from '../common.js';
import './socket.js';
import type {} from '@axium/server/database';

const columns = { systems: { type: SystemType } };

bindColumns(columns);

declare module '@axium/server/database' {
	export interface Schema extends WithColumns<FromSchemaFile<typeof schema>, typeof columns> {}
}
