import { objectsOf, type ObjectType, type SyncedObject } from '../sync.js';
import { sync as syncCache } from './cache.js';

export function get<Type extends ObjectType>(type: Type): SyncedObject<Type>[] {
	return objectsOf(syncCache.data!.objects, type);
}

/** Pull changes from the server into the local cache. */
export async function pull(): Promise<void> {
	await syncCache.update();
}
