import type * as ai from '../common.js';
import Cache from '@axium/client/cache';
import { fetchAPI } from '@axium/client/requests';

const approvalCache = new Cache<[string], ai.ApprovalInfo>(name => fetchAPI('GET', 'ai/approvals/:key', {}, name), {
	ttl: { minutes: 5 },
});

/** How a tool or tool group is approved, by either's name */
export async function approvalInfo(name: string): Promise<ai.ApprovalInfo> {
	return await approvalCache.get(name);
}

/** The value of each field: the one in `grant` while it is still a choice, and the default otherwise */
export function completeGrant(info: ai.ApprovalInfo, grant: ai.Grant = {}): ai.Grant {
	return Object.fromEntries(
		info.fields.map(field => {
			const value = grant[field.key];
			return [field.key, field.choices.some(choice => choice.value == value) ? value : field.default];
		})
	);
}

/** What a decision allows: the tool group, or the tool itself, and the user's choices for its fields */
export interface Approved {
	key: string;
	grant?: ai.Grant;
}
