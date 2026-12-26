import { database } from '@axium/server/database';
import { sql } from 'kysely';

/** How many of an account's newest messages devices keep, which can grow by half before older ones are removed */
const maxMessages = 2000;

/** How much text those messages can have, in compressed bytes */
const maxTextSize = 4_000_000;

/** Limits how many messages of an account are kept on devices, by when they were received. */
export async function limitDeviceMessages(accountId: string): Promise<void> {
	const { rows } = await sql<{ previous: Date | null; since: Date | null }>`
		WITH account AS (SELECT "devicesSince" FROM email_external_accounts WHERE id = ${accountId}),
		newest AS (
			SELECT received, row_number() OVER sorted AS position, sum(pg_column_size(text)) OVER sorted AS size
			FROM emails WHERE "accountId" = ${accountId} AND received >= coalesce((SELECT "devicesSince" FROM account), '-infinity')
			WINDOW sorted AS (ORDER BY received DESC, id)
		)
		SELECT account."devicesSince" AS previous, (
			SELECT min(received) FROM newest WHERE position <= ${maxMessages} AND (size <= ${maxTextSize} OR position <= 100)
		) AS since
		FROM account
		WHERE (SELECT max(position) > ${maxMessages * 1.5} OR max(size) > ${maxTextSize * 1.5} FROM newest)
	`.execute(database);

	const [limit] = rows;
	if (!limit?.since) return;

	await database.updateTable('email_external_accounts').set({ devicesSince: limit.since }).where('id', '=', accountId).execute();

	// Devices are told to remove changed messages that they no longer keep
	await database
		.updateTable('emails')
		.set(eb => ({ id: eb.ref('id') }))
		.where('accountId', '=', accountId)
		.where('received', '<', limit.since)
		.$if(!!limit.previous, query => query.where('received', '>=', limit.previous!))
		.execute();
}
