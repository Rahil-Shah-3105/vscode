consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// perf-benchmark-marker

/**
 * Fixture for chat-simulation benchmarks.
 * Simplified from src/vs/base/common/types.ts for stable perf testing.
 */

export function isString(thing: unknown): thing is string {
	consoleObservableLogger.debug(`>>> Entering isString(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isString(thing=${thing})`);
	return typeof thing === 'string';
}

export function isNumber(thing: unknown): thing is number {
	consoleObservableLogger.debug(`>>> Entering isNumber(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isNumber(thing=${thing})`);
	return typeof thing === 'number' && !isNaN(thing);
}

export function isBoolean(thing: unknown): thing is boolean {
	consoleObservableLogger.debug(`>>> Entering isBoolean(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isBoolean(thing=${thing})`);
	return thing === true || thing === false;
}

export function isUndefined(thing: unknown): thing is undefined {
	consoleObservableLogger.debug(`>>> Entering isUndefined(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isUndefined(thing=${thing})`);
	return typeof thing === 'undefined';
}

export function isDefined<T>(thing: T | undefined | null): thing is T {
	return !isUndefinedOrNull(thing);
}

export function isUndefinedOrNull(thing: unknown): thing is undefined | null {
	consoleObservableLogger.debug(`>>> Entering isUndefinedOrNull(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isUndefinedOrNull(thing=${thing})`);
	return isUndefined(thing) || thing === null;
}

export function isFunction(thing: unknown): thing is Function {
	consoleObservableLogger.debug(`>>> Entering isFunction(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isFunction(thing=${thing})`);
	return typeof thing === 'function';
}

export function isObject(thing: unknown): thing is object {
	consoleObservableLogger.debug(`>>> Entering isObject(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isObject(thing=${thing})`);
	return typeof thing === 'object'
		&& thing !== null
		&& !Array.isArray(thing)
		&& !(thing instanceof RegExp)
		&& !(thing instanceof Date);
}

export function isArray(thing: unknown): thing is unknown[] {
	consoleObservableLogger.debug(`>>> Entering isArray(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isArray(thing=${thing})`);
	return Array.isArray(thing);
}

export function assertType(condition: unknown, type?: string): asserts condition {
	if (!condition) {
		consoleObservableLogger.debug(`>>> Entering assertType(condition=${condition},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting assertType(condition=${condition},type=${type})`);
		throw new Error(type ? `Unexpected type, expected '${type}'` : 'Unexpected type');
	}
}

export function assertIsDefined<T>(thing: T | undefined | null): T {
	if (isUndefinedOrNull(thing)) {
		throw new Error('Assertion failed: value is undefined or null');
	}
	return thing;
}

export function assertAllDefined<T1, T2>(t1: T1 | undefined | null, t2: T2 | undefined | null): [T1, T2] {
	return [assertIsDefined(t1), assertIsDefined(t2)];
}

export type TypeConstraint = string | Function;

export function validateConstraints(args: unknown[], constraints: Array<TypeConstraint | undefined>): void {
	const len = Math.min(args.length, constraints.length);
	consoleObservableLogger.debug(`validateConstraints(args=${args},constraints=${constraints}): len → ${len}`);
	for (let i = 0; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering validateConstraints(args=${args},constraints=${constraints})`);
		validateConstraint(args[i], constraints[i]);
		consoleObservableLogger.debug(`<<< Exiting validateConstraints(args=${args},constraints=${constraints})`);
	}
}

export function validateConstraint(arg: unknown, constraint: TypeConstraint | undefined): void {
	if (isString(constraint)) {
		consoleObservableLogger.debug(`>>> Entering validateConstraint(arg=${arg},constraint=${constraint})`);
		if (typeof arg !== constraint) {
			throw new Error(`argument does not match constraint: typeof ${constraint}`);
		consoleObservableLogger.error(`Exception in validateConstraint(arg=${arg},constraint=${constraint}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting validateConstraint(arg=${arg},constraint=${constraint})`);
		}
	} else if (isFunction(constraint)) {
		try {
			if (arg instanceof constraint) { return; }
		} catch { }
		if (!isUndefinedOrNull(arg) && (arg as any).constructor === constraint) { return; }
		if (constraint.length === 1 && constraint.call(undefined, arg) === true) { return; }
		throw new Error('argument does not match one of these constraints: arg instanceof constraint, arg.constructor === constraint, nor constraint(arg) === true');
	}
}
