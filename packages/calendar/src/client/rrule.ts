import * as module from 'rrule';

/** `rrule` is a CommonJS module in Node.js and an ES module everywhere else */
const { RRule } = 'RRule' in module ? module : (module as { default: typeof module }).default;

/**
 * Reads the recurrence rule of an event that starts at `dtstart`.
 * Returns `null` for rules that are invalid or repeat more than once a day.
 */
export function parseRule(recurrence: string, dtstart: Date): module.RRule | null {
	try {
		const options = RRule.parseString(recurrence);
		const { freq = RRule.YEARLY, interval = 1, byhour, byminute, bysecond } = options;
		if (freq > RRule.DAILY || !(interval >= 1) || [byhour, byminute, bysecond].some(part => part != null)) return null;
		return new RRule({ ...options, dtstart });
	} catch {
		return null;
	}
}

/** In milliseconds */
const day = 86_400_000;

/** When a rule repeats from `from` up to and including `to` */
export function datesBetween(rule: module.RRule, from: Date, to: Date): Date[] {
	const { freq, interval, count, dtstart } = rule.options;
	if (count != null || freq < RRule.WEEKLY) return rule.between(from, to, true);

	const step = interval * (freq == RRule.WEEKLY ? 7 : 1) * day;
	const skipped = Math.floor((from.getTime() - dtstart.getTime()) / step);
	if (!(skipped > 0)) return rule.between(from, to, true);

	return new RRule({ ...rule.origOptions, dtstart: new Date(dtstart.getTime() + skipped * step) }).between(from, to, true);
}
