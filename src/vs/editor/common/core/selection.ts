consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IPosition, Position } from './position.js';
import { Range } from './range.js';

/**
 * A selection in the editor.
 * The selection is a range that has an orientation.
 */
export interface ISelection {
	/**
	 * The line number on which the selection has started.
	 */
	readonly selectionStartLineNumber: number;
	/**
	 * The column on `selectionStartLineNumber` where the selection has started.
	 */
	readonly selectionStartColumn: number;
	/**
	 * The line number on which the selection has ended.
	 */
	readonly positionLineNumber: number;
	/**
	 * The column on `positionLineNumber` where the selection has ended.
	 */
	readonly positionColumn: number;
}

/**
 * The direction of a selection.
 */
export const enum SelectionDirection {
	/**
	 * The selection starts above where it ends.
	 */
	LTR,
	/**
	 * The selection starts below where it ends.
	 */
	RTL
}

/**
 * A selection in the editor.
 * The selection is a range that has an orientation.
 */
export class Selection extends Range {
	/**
	 * The line number on which the selection has started.
	 */
	public readonly selectionStartLineNumber: number;
	/**
	 * The column on `selectionStartLineNumber` where the selection has started.
	 */
	public readonly selectionStartColumn: number;
	/**
	 * The line number on which the selection has ended.
	 */
	public readonly positionLineNumber: number;
	/**
	 * The column on `positionLineNumber` where the selection has ended.
	 */
	public readonly positionColumn: number;

	constructor(selectionStartLineNumber: number, selectionStartColumn: number, positionLineNumber: number, positionColumn: number) {
		super(selectionStartLineNumber, selectionStartColumn, positionLineNumber, positionColumn);
		consoleObservableLogger.debug(`>>> Entering constructor(selectionStartLineNumber=${selectionStartLineNumber},selectionStartColumn=${selectionStartColumn},positionLineNumber=${positionLineNumber},positionColumn=${positionColumn})`);
		this.selectionStartLineNumber = selectionStartLineNumber;
		consoleObservableLogger.debug(`constructor(selectionStartLineNumber=${selectionStartLineNumber},selectionStartColumn=${selectionStartColumn},positionLineNumber=${positionLineNumber},positionColumn=${positionColumn}): this.selectionStartLineNumber → ${this.selectionStartLineNumber}`);
		consoleObservableLogger.debug(`constructor(selectionStartLineNumber=${selectionStartLineNumber},selectionStartColumn=${selectionStartColumn},positionLineNumber=${positionLineNumber},positionColumn=${positionColumn}): this.positionColumn → ${this.positionColumn}`);
		this.selectionStartColumn = selectionStartColumn;
		this.positionLineNumber = positionLineNumber;
		this.positionColumn = positionColumn;
	}

	/**
	 * Transform to a human-readable representation.
	 */
	public override toString(): string {
		consoleObservableLogger.debug('>>> Entering toString()');
		consoleObservableLogger.debug('<<< Exiting toString()');
		return '[' + this.selectionStartLineNumber + ',' + this.selectionStartColumn + ' -> ' + this.positionLineNumber + ',' + this.positionColumn + ']';
	}

	/**
	 * Test if equals other selection.
	 */
	public equalsSelection(other: ISelection): boolean {
		consoleObservableLogger.debug(`>>> Entering equalsSelection(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equalsSelection(other=${other})`);
		return (
			Selection.selectionsEqual(this, other)
		);
	}

	/**
	 * Test if the two selections are equal.
	 */
	public static selectionsEqual(a: ISelection, b: ISelection): boolean {
		consoleObservableLogger.debug(`>>> Entering selectionsEqual(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting selectionsEqual(a=${a},b=${b})`);
		return (
			a.selectionStartLineNumber === b.selectionStartLineNumber &&
			a.selectionStartColumn === b.selectionStartColumn &&
			a.positionLineNumber === b.positionLineNumber &&
			a.positionColumn === b.positionColumn
		);
	}

	/**
	 * Get directions (LTR or RTL).
	 */
	public getDirection(): SelectionDirection {
		if (this.selectionStartLineNumber === this.startLineNumber && this.selectionStartColumn === this.startColumn) {
			consoleObservableLogger.debug('>>> Entering getDirection()');
		consoleObservableLogger.debug('<<< Exiting getDirection()');
			return SelectionDirection.LTR;
		}
		return SelectionDirection.RTL;
	}

	/**
	 * Create a new selection with a different `positionLineNumber` and `positionColumn`.
	 */
	public override setEndPosition(endLineNumber: number, endColumn: number): Selection {
		if (this.getDirection() === SelectionDirection.LTR) {
			consoleObservableLogger.debug(`>>> Entering setEndPosition(endLineNumber=${endLineNumber},endColumn=${endColumn})`);
		consoleObservableLogger.debug(`<<< Exiting setEndPosition(endLineNumber=${endLineNumber},endColumn=${endColumn})`);
			return new Selection(this.startLineNumber, this.startColumn, endLineNumber, endColumn);
		}
		return new Selection(endLineNumber, endColumn, this.startLineNumber, this.startColumn);
	}

	/**
	 * Get the position at `positionLineNumber` and `positionColumn`.
	 */
	public getPosition(): Position {
		consoleObservableLogger.debug('>>> Entering getPosition()');
		consoleObservableLogger.debug('<<< Exiting getPosition()');
		return new Position(this.positionLineNumber, this.positionColumn);
	}

	/**
	 * Get the position at the start of the selection.
	*/
	public getSelectionStart(): Position {
		consoleObservableLogger.debug('>>> Entering getSelectionStart()');
		consoleObservableLogger.debug('<<< Exiting getSelectionStart()');
		return new Position(this.selectionStartLineNumber, this.selectionStartColumn);
	}

	/**
	 * Create a new selection with a different `selectionStartLineNumber` and `selectionStartColumn`.
	 */
	public override setStartPosition(startLineNumber: number, startColumn: number): Selection {
		if (this.getDirection() === SelectionDirection.LTR) {
			consoleObservableLogger.debug(`>>> Entering setStartPosition(startLineNumber=${startLineNumber},startColumn=${startColumn})`);
		consoleObservableLogger.debug(`<<< Exiting setStartPosition(startLineNumber=${startLineNumber},startColumn=${startColumn})`);
			return new Selection(startLineNumber, startColumn, this.endLineNumber, this.endColumn);
		}
		return new Selection(this.endLineNumber, this.endColumn, startLineNumber, startColumn);
	}

	// ----

	/**
	 * Create a `Selection` from one or two positions
	 */
	public static override fromPositions(start: IPosition, end: IPosition = start): Selection {
		consoleObservableLogger.debug(`>>> Entering fromPositions(start=${start},end=${end})`);
		consoleObservableLogger.debug(`<<< Exiting fromPositions(start=${start},end=${end})`);
		return new Selection(start.lineNumber, start.column, end.lineNumber, end.column);
	}

	/**
	 * Creates a `Selection` from a range, given a direction.
	 */
	public static fromRange(range: Range, direction: SelectionDirection): Selection {
		if (direction === SelectionDirection.LTR) {
			consoleObservableLogger.debug(`>>> Entering fromRange(range=${range},direction=${direction})`);
			consoleObservableLogger.debug(`<<< Exiting fromRange(range=${range},direction=${direction})`);
			return new Selection(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn);
		} else {
			return new Selection(range.endLineNumber, range.endColumn, range.startLineNumber, range.startColumn);
		}
	}

	/**
	 * Create a `Selection` from an `ISelection`.
	 */
	public static liftSelection(sel: ISelection): Selection {
		consoleObservableLogger.debug(`>>> Entering liftSelection(sel=${sel})`);
		consoleObservableLogger.debug(`<<< Exiting liftSelection(sel=${sel})`);
		return new Selection(sel.selectionStartLineNumber, sel.selectionStartColumn, sel.positionLineNumber, sel.positionColumn);
	}

	/**
	 * `a` equals `b`.
	 */
	public static selectionsArrEqual(a: ISelection[], b: ISelection[]): boolean {
		if (a && !b || !a && b) {
			consoleObservableLogger.debug(`>>> Entering selectionsArrEqual(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting selectionsArrEqual(a=${a},b=${b})`);
			return false;
		}
		if (!a && !b) {
			return true;
		}
		if (a.length !== b.length) {
			return false;
		}
		for (let i = 0, len = a.length; i < len; i++) {
			if (!this.selectionsEqual(a[i], b[i])) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Test if `obj` is an `ISelection`.
	 */
	public static isISelection(obj: unknown): obj is ISelection {
		consoleObservableLogger.debug(`>>> Entering isISelection(obj=${obj})`);
		consoleObservableLogger.debug(`<<< Exiting isISelection(obj=${obj})`);
		return (
			!!obj
			&& (typeof (obj as ISelection).selectionStartLineNumber === 'number')
			&& (typeof (obj as ISelection).selectionStartColumn === 'number')
			&& (typeof (obj as ISelection).positionLineNumber === 'number')
			&& (typeof (obj as ISelection).positionColumn === 'number')
		);
	}

	/**
	 * Create with a direction.
	 */
	public static createWithDirection(startLineNumber: number, startColumn: number, endLineNumber: number, endColumn: number, direction: SelectionDirection): Selection {

		if (direction === SelectionDirection.LTR) {
			consoleObservableLogger.debug(`>>> Entering createWithDirection(startLineNumber=${startLineNumber},startColumn=${startColumn},endLineNumber=${endLineNumber},endColumn=${endColumn},direction=${direction})`);
		consoleObservableLogger.debug(`<<< Exiting createWithDirection(startLineNumber=${startLineNumber},startColumn=${startColumn},endLineNumber=${endLineNumber},endColumn=${endColumn},direction=${direction})`);
			return new Selection(startLineNumber, startColumn, endLineNumber, endColumn);
		}

		return new Selection(endLineNumber, endColumn, startLineNumber, startColumn);
	}
}
