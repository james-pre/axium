import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';

/** The device's shared data, such as its contacts and calendars */
export function resolver(): android.content.ContentResolver {
	return Utils.android.getApplicationContext().getContentResolver();
}

/** Runs `read` for each row of a query. */
export function query<T>(
	uri: android.net.Uri,
	columns: string[],
	where: string | null,
	parameters: string[],
	read: (cursor: android.database.Cursor) => T,
	order: string | null = null
): T[] {
	const cursor = resolver().query(uri, columns, where!, parameters, order!);
	if (!cursor) throw new Error(text('mobile.device_sync.unreadable'));
	const results: T[] = [];
	try {
		while (cursor.moveToNext()) results.push(read(cursor));
	} finally {
		cursor.close();
	}
	return results;
}

export function contentValues(columns: Record<string, string | null>): android.content.ContentValues {
	const values = new android.content.ContentValues();
	for (const [column, value] of Object.entries(columns)) values.put(column, value!);
	return values;
}

/** Limits `uri` to an account's rows and allows changing what only its sync adapter can, without marking rows as changed. */
export function asSyncAdapter(uri: android.net.Uri, account: android.accounts.Account): android.net.Uri {
	return uri
		.buildUpon()
		.appendQueryParameter('caller_is_syncadapter', 'true')
		.appendQueryParameter('account_name', account.name)
		.appendQueryParameter('account_type', account.type)
		.build();
}
