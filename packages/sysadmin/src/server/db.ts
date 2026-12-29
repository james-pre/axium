import { bindColumns } from '@axium/server/db/columns';
import '../.db.js';
import { SystemType } from '../common.js';
import './socket.js';
import type {} from '@axium/server/database';

export const columns = { systems: { type: SystemType } };

bindColumns(columns);
