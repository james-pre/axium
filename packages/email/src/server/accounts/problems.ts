import * as io from 'ioium/node';
import type { AccountProblem } from '../../common.js';

export class AccountError extends Error {
	name = 'AccountError';

	constructor(
		public readonly problem: AccountProblem,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
	}
}

/** Response codes of failed logins that can succeed later with the same password */
const temporaryLoginCodes = ['UNAVAILABLE', 'INUSE', 'LIMIT', 'SERVERBUG'];

const certificateError = /CERT|UNABLE_TO_GET_ISSUER|UNABLE_TO_VERIFY|self-signed|unable to (?:get|verify)|altname/i;

const connectionErrors = [
	'ECONNREFUSED',
	'ECONNRESET',
	'ECONNECTION',
	'EHOSTUNREACH',
	'ENETUNREACH',
	'ENOTFOUND',
	'EPIPE',
	'ESOCKET',
	'ETIMEDOUT',
	'EDNS',
	'EAI_AGAIN',
	'CONNECT_TIMEOUT',
	'GREETING_TIMEOUT',
	'NoConnection',
	'EConnectionClosed',
	'ETIMEOUT',
];

/** Why an operation with a mail server failed */
export function problemOf(error: any): AccountProblem {
	if (error instanceof AccountError) return error.problem;

	if (error?.authenticationFailed) return temporaryLoginCodes.includes(error.serverResponseCode) ? 'unreachable' : 'login';
	if (error?.code == 'EAUTH') return error.responseCode < 500 ? 'unreachable' : 'login';

	if (certificateError.test(`${error?.code} ${error?.cause?.code} ${io.errorText(error)}`)) return 'certificate';
	if (connectionErrors.includes(error?.code)) return 'unreachable';
	if (error?.cause) return problemOf(error.cause);
	return 'unknown';
}
