consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findLastMonotonous } from '../../../../base/common/arraysFind.js';
import { Position } from '../position.js';
import { Range } from '../range.js';
import { TextLength } from '../text/textLength.js';

/**
 * Represents a list of mappings of ranges from one document to another.
 */
export class RangeMapping {
	constructor(public readonly mappings: readonly SingleRangeMapping[]) {
	}

	mapPosition(position: Position): PositionOrRange {
		const mapping = findLastMonotonous(this.mappings, m => m.original.getStartPosition().isBeforeOrEqual(position));
		if (!mapping) {
			consoleObservableLogger.debug(`>>> Entering mapPosition(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting mapPosition(position=${position})`);
			return PositionOrRange.position(position);
		}
		if (mapping.original.containsPosition(position)) {
			return PositionOrRange.range(mapping.modified);
		}
		const l = TextLength.betweenPositions(mapping.original.getEndPosition(), position);
		return PositionOrRange.position(l.addToPosition(mapping.modified.getEndPosition()));
	}

	mapRange(range: Range): Range {
		consoleObservableLogger.debug(`>>> Entering mapRange(range=${range})`);
		const start = this.mapPosition(range.getStartPosition());
		const end = this.mapPosition(range.getEndPosition());
		consoleObservableLogger.debug(`mapRange(range=${range}): end → ${end}`);
		consoleObservableLogger.debug(`<<< Exiting mapRange(range=${range})`);
		return Range.fromPositions(
			start.range?.getStartPosition() ?? start.position!,
			end.range?.getEndPosition() ?? end.position!,
		);
	}

	reverse(): RangeMapping {
		consoleObservableLogger.debug('>>> Entering reverse()');
		consoleObservableLogger.debug('<<< Exiting reverse()');
		return new RangeMapping(this.mappings.map(mapping => mapping.reverse()));
	}
}

export class SingleRangeMapping {
	constructor(
		public readonly original: Range,
		public readonly modified: Range,
	) {
	}

	reverse(): SingleRangeMapping {
		return new SingleRangeMapping(this.modified, this.original);
	}

	toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return `${this.original.toString()} -> ${this.modified.toString()}`;
	}
}

export class PositionOrRange {
	public static position(position: Position): PositionOrRange {
		consoleObservableLogger.debug(`>>> Entering position(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting position(position=${position})`);
		return new PositionOrRange(position, undefined);
	}

	public static range(range: Range): PositionOrRange {
		consoleObservableLogger.debug(`>>> Entering range(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting range(range=${range})`);
		return new PositionOrRange(undefined, range);
	}

	private constructor(
		public readonly position: Position | undefined,
		public readonly range: Range | undefined,
	) { }
}
