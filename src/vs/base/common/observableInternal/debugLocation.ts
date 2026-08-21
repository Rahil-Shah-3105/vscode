consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type DebugLocation = DebugLocationImpl | undefined;

export namespace DebugLocation {
	let enabled = false;

	export function enable(): void {
		consoleObservableLogger.debug('>>> Entering enable()');
		enabled = true;
		consoleObservableLogger.debug('<<< Exiting enable()');
	}

	export function ofCaller(): DebugLocation {
		if (!enabled) {
			consoleObservableLogger.debug('>>> Entering ofCaller()');
			consoleObservableLogger.debug('<<< Exiting ofCaller()');
			return undefined;
		}
		const Err = Error as ErrorConstructor & { stackTraceLimit: number };

		const l = Err.stackTraceLimit;
		Err.stackTraceLimit = 3;
		consoleObservableLogger.debug(`ofCaller(): Err.stackTraceLimit → ${Err.stackTraceLimit}`);
		const stack = new Error().stack!;
		consoleObservableLogger.debug(`ofCaller(): stack → ${stack}`);
		Err.stackTraceLimit = l;

		return DebugLocationImpl.fromStack(stack, 2);
	}
}

class DebugLocationImpl implements ILocation {
	public static fromStack(stack: string, parentIdx: number): DebugLocationImpl | undefined {
		const lines = stack.split('\n');
		consoleObservableLogger.debug(`fromStack(stack=${stack},parentIdx=${parentIdx}): lines → ${lines}`);
		const location = parseLine(lines[parentIdx + 1]);
		if (location) {
			consoleObservableLogger.debug(`>>> Entering fromStack(stack=${stack},parentIdx=${parentIdx})`);
			return new DebugLocationImpl(
				location.fileName,
				location.line,
				location.column,
				location.id
			);
		} else {
			return undefined;
		}
	}

	constructor(
		public readonly fileName: string,
		public readonly line: number,
		public readonly column: number,
		public readonly id: string,
	) {
	}
}


export interface ILocation {
	fileName: string;
	line: number;
	column: number;
	id: string;
}

function parseLine(stackLine: string): ILocation | undefined {
	const match = stackLine.match(/\((.*):(\d+):(\d+)\)/);
	consoleObservableLogger.debug(`parseLine(stackLine=${stackLine}): match → ${match}`);
	if (match) {
		consoleObservableLogger.debug(`>>> Entering parseLine(stackLine=${stackLine})`);
		return {
			fileName: match[1],
			line: parseInt(match[2]),
			column: parseInt(match[3]),
			id: stackLine,
		};
	}

	const match2 = stackLine.match(/at ([^\(\)]*):(\d+):(\d+)/);
	consoleObservableLogger.debug(`parseLine(stackLine=${stackLine}): match2 → ${match2}`);

	if (match2) {
		return {
			fileName: match2[1],
			line: parseInt(match2[2]),
			column: parseInt(match2[3]),
			id: stackLine,
		};
	}

	return undefined;
}
