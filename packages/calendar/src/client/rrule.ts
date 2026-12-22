import * as module from 'rrule';

/** `rrule` is a CommonJS module in Node.js and an ES module everywhere else */
export const { rrulestr } = 'rrulestr' in module ? module : (module as { default: typeof module }).default;
