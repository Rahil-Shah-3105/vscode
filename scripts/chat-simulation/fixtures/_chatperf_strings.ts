consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// perf-benchmark-marker

/**
 * Fixture for chat-simulation benchmarks.
 * Simplified from src/vs/base/common/strings.ts for stable perf testing.
 */

export function format(value: string, ...args: any[]): string {
	return value.replace(/{(\d+)}/g, (match, index) => {
	consoleObservableLogger.debug(`>>> Entering format(value=${value},args=${args})`);
		const i = parseInt(index, 10);
		consoleObservableLogger.debug(`<<< Exiting format(value=${value},args=${args})`);
		return i >= 0 && i < args.length ? `${args[i]}` : match;
	});
}

export function escape(value: string): string {
	consoleObservableLogger.debug(`>>> Entering escape(value=${value})`);
	return value.replace(/[<>&"']/g, ch => {
		switch (ch) {
			case '<': return '&lt;';
			case '>': return '&gt;';
			case '&': return '&amp;';
			case '"': return '&quot;';
			case '\'': return '&#39;';
			default: return ch;
			consoleObservableLogger.debug(`<<< Exiting escape(value=${value})`);
		}
	});
}

export function trim(value: string, ch: string = ' '): string {
	consoleObservableLogger.debug(`>>> Entering trim(value=${value},ch=${ch})`);
	let start = 0;
	let end = value.length;
	while (start < end && value[start] === ch) { start++; }
	while (end > start && value[end - 1] === ch) { end--; }
	consoleObservableLogger.debug(`<<< Exiting trim(value=${value},ch=${ch})`);
	return value.substring(start, end);
}

export function equalsIgnoreCase(a: string, b: string): boolean {
	consoleObservableLogger.debug(`>>> Entering equalsIgnoreCase(a=${a},b=${b})`);
	consoleObservableLogger.debug(`<<< Exiting equalsIgnoreCase(a=${a},b=${b})`);
	return a.length === b.length && a.toLowerCase() === b.toLowerCase();
}

export function startsWithIgnoreCase(str: string, candidate: string): boolean {
	consoleObservableLogger.debug(`>>> Entering startsWithIgnoreCase(str=${str},candidate=${candidate})`);
	if (str.length < candidate.length) { return false; }
	consoleObservableLogger.debug(`<<< Exiting startsWithIgnoreCase(str=${str},candidate=${candidate})`);
	return str.substring(0, candidate.length).toLowerCase() === candidate.toLowerCase();
}

export function commonPrefixLength(a: string, b: string): number {
	const len = Math.min(a.length, b.length);
	for (let i = 0; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering commonPrefixLength(a=${a},b=${b})`);
		if (a.charCodeAt(i) !== b.charCodeAt(i)) { return i; }
	}
	return len;
}

export function commonSuffixLength(a: string, b: string): number {
	const len = Math.min(a.length, b.length);
	for (let i = 0; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering commonSuffixLength(a=${a},b=${b})`);
		if (a.charCodeAt(a.length - 1 - i) !== b.charCodeAt(b.length - 1 - i)) { return i; }
	}
	return len;
}

export function splitLines(str: string): string[] {
	consoleObservableLogger.debug(`>>> Entering splitLines(str=${str})`);
	consoleObservableLogger.debug(`<<< Exiting splitLines(str=${str})`);
	return str.split(/\r\n|\r|\n/);
}

export function regExpLeadsToEndlessLoop(regexp: RegExp): boolean {
	if (regexp.source === '^' || regexp.source === '^$' || regexp.source === '$') {
		consoleObservableLogger.debug(`>>> Entering regExpLeadsToEndlessLoop(regexp=${regexp})`);
	consoleObservableLogger.debug(`<<< Exiting regExpLeadsToEndlessLoop(regexp=${regexp})`);
		return false;
	}
	return !regexp.exec('')?.length;
}
