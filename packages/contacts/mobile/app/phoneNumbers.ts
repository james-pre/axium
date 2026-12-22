import { format } from '@axium/contacts/client';
import type { Phone } from '@axium/contacts/common';
import { text } from '@james-pre/locales';
import { Utils } from '@nativescript/core';

/** Calling codes with one or two digits; the rest have three */
const shortCallingCodes = new Set(
	(
		'1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 ' +
		'60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'
	).split(' ')
);

function splitCallingCode(digits: string): Pick<Phone, 'country' | 'number'> {
	const length = [1, 2].find(length => shortCallingCodes.has(digits.slice(0, length))) ?? 3;
	return { country: Number(digits.slice(0, length)), number: BigInt(digits.slice(length)) };
}

/** The user's country as an ISO 3166-1 alpha-2 code, from their mobile network or their language settings */
export function deviceCountry(): string {
	const context = Utils.android.getApplicationContext();
	const manager = context.getSystemService(android.telephony.TelephonyManager.class) as android.telephony.TelephonyManager | null;
	return (
		manager?.getSimCountryIso() ||
		manager?.getNetworkCountryIso() ||
		java.util.Locale.getDefault().getCountry() ||
		'US'
	).toUpperCase();
}

/** Reads a phone number as people write it, using the user's country for numbers without a calling code. */
export function parsePhone(written: string): Pick<Phone, 'country' | 'number'> {
	const international = android.telephony.PhoneNumberUtils.formatNumberToE164(written, deviceCountry());
	if (international) return splitCallingCode(international.slice(1));

	const digits = written.replaceAll(/\D/g, '');
	if (!digits || /[^\d\s()+./-]/.test(written)) throw new Error(text('contacts.mobile.invalid_phone', { number: written }));
	if (written.trim().startsWith('+') && digits.length > 4) return splitCallingCode(digits);
	return { country: null, number: BigInt(digits) };
}

export function dialedNumber(phone: Pick<Phone, 'country' | 'number'>): string {
	return (phone.country ? '+' + phone.country : '') + phone.number;
}

/** Formats a phone number the way the user's country writes it. */
export function formatPhone(phone: Phone): string {
	return android.telephony.PhoneNumberUtils.formatNumber(dialedNumber(phone), deviceCountry()) ?? format.phone(phone);
}
