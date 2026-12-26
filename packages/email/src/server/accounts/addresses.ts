import { getConfig } from '@axium/core/plugins';
import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { AccountError } from './problems.js';

const reserved = new BlockList();

for (const [network, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 3],
] as const) {
	reserved.addSubnet(network, prefix, 'ipv4');
}

const global = new BlockList();
global.addSubnet('2000::', 3, 'ipv6');

for (const [network, prefix] of [
	['2001::', 23],
	['2001:db8::', 32],
	['2002::', 16],
	['3fff::', 20],
] as const) {
	reserved.addSubnet(network, prefix, 'ipv6');
}

/** Whether an address is on the public internet */
export function isPublic(address: string): boolean {
	if (isIPv4(address)) return !reserved.check(address, 'ipv4');
	return global.check(address, 'ipv6') && !reserved.check(address, 'ipv6');
}

/** Whether an entry of the `allowed_addresses` config includes an address and port */
export function matchesEntry(entry: string, address: string, port: number): boolean {
	const [, bracketed, plain, entryPort] = /^(?:\[([^\]]+)\]|([\d./]+))(?::(\d+))?$/.exec(entry) ?? [];
	if (entryPort && Number(entryPort) != port) return false;

	const [network, prefix] = (bracketed ?? plain ?? entry).split('/');
	const family = isIPv4(network) ? 'ipv4' : 'ipv6';
	const list = new BlockList();
	try {
		if (prefix) list.addSubnet(network, Number(prefix), family);
		else list.addAddress(network, family);
	} catch {
		return false;
	}
	return list.check(address, isIPv4(address) ? 'ipv4' : 'ipv6');
}

/** The IP address to connect to for a host, which has to be public or allowed by an admin. */
export async function resolveHost(host: string, port: number): Promise<string> {
	const { allowed_addresses } = getConfig('@axium/email').accounts;

	const addresses = await lookup(host, { all: true }).catch(cause => {
		throw new AccountError('unreachable', `Could not find ${host}`, { cause });
	});

	const allowed = addresses.find(
		({ address }) => isPublic(address) || allowed_addresses.some(entry => matchesEntry(entry, address, port))
	);
	if (!allowed) throw new AccountError('refused', `Connections to ${host} are not allowed`);
	return allowed.address;
}
