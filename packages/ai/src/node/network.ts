import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

function blockList(ipv4: [string, number][], ipv6: [string, number][]): BlockList {
	const list = new BlockList();
	for (const [network, prefix] of ipv4) list.addSubnet(network, prefix, 'ipv4');
	for (const [network, prefix] of ipv6) list.addSubnet(network, prefix, 'ipv6');
	return list;
}

/** Addresses the model may never reach, including the server itself */
const reserved = blockList(
	[
		['0.0.0.0', 8],
		['127.0.0.0', 8],
		['192.0.0.0', 24],
		['198.18.0.0', 15],
		['224.0.0.0', 4],
		['240.0.0.0', 4],
	],
	[
		['::', 128],
		['::1', 128],
		['64:ff9b::', 96],
		['2001::', 32],
		['2002::', 16],
		['ff00::', 8],
	]
);

/** Local network addresses, which the model can only reach when private access is allowed */
const local = blockList(
	[
		['10.0.0.0', 8],
		['100.64.0.0', 10],
		['169.254.0.0', 16],
		['172.16.0.0', 12],
		['192.168.0.0', 16],
	],
	[
		['fc00::', 7],
		['fe80::', 10],
	]
);

/** Whether an address can't be reached. Anything that isn't an IP address counts as blocked. */
export function isBlocked(address: string, allowPrivate: boolean = false): boolean {
	const family = isIP(address);
	if (!family) return true;
	const type = family == 6 ? 'ipv6' : 'ipv4';
	return reserved.check(address, type) || (!allowPrivate && local.check(address, type));
}

/** Resolves like `dns.lookup`, but fails for blocked addresses */
export function restrictedLookup(allowPrivate: boolean): LookupFunction {
	return ((hostname: string, options: LookupOptions, callback: (...args: any[]) => void) => {
		dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
			if (error) return callback(error);
			if (!addresses.length || addresses.some(entry => isBlocked(entry.address, allowPrivate))) {
				return callback(new Error(`${hostname} resolves to a ${allowPrivate ? 'reserved' : 'private or reserved'} address`));
			}
			if (options.all) callback(null, addresses);
			else callback(null, addresses[0].address, addresses[0].family);
		});
	}) as LookupFunction;
}

export const publicLookup = restrictedLookup(false);

/** Throws if `hostname` is an IP address literal that is blocked */
export function checkLiteral(hostname: string, allowPrivate: boolean = false): void {
	const literal = hostname.replace(/^\[|\]$/g, '');
	if (isIP(literal) && isBlocked(literal, allowPrivate)) {
		throw new Error(`${literal} is a ${allowPrivate ? 'reserved' : 'private or reserved'} address`);
	}
}
