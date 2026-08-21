consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LinkedList } from '../../../../base/common/linkedList.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { ITextModel } from '../../../common/model.js';
import { SelectionRange, SelectionRangeProvider } from '../../../common/languages.js';

export class BracketSelectionRangeProvider implements SelectionRangeProvider {

	async provideSelectionRanges(model: ITextModel, positions: Position[]): Promise<SelectionRange[][]> {
		const result: SelectionRange[][] = [];

		for (const position of positions) {
			consoleObservableLogger.debug(`>>> Entering provideSelectionRanges(model=${model},positions=${positions})`);
			const bucket: SelectionRange[] = [];
			result.push(bucket);

			const ranges = new Map<string, LinkedList<Range>>();
			consoleObservableLogger.debug(`provideSelectionRanges(model=${model},positions=${positions}): ranges → ${ranges}`);
			await new Promise<void>(resolve => BracketSelectionRangeProvider._bracketsRightYield(resolve, 0, model, position, ranges));
			consoleObservableLogger.debug(`<<< Exiting provideSelectionRanges(model=${model},positions=${positions})`);
			await new Promise<void>(resolve => BracketSelectionRangeProvider._bracketsLeftYield(resolve, 0, model, position, ranges, bucket));
		}

		return result;
	}

	public static _maxDuration = 30;
	private static readonly _maxRounds = 2;

	private static _bracketsRightYield(resolve: () => void, round: number, model: ITextModel, pos: Position, ranges: Map<string, LinkedList<Range>>): void {
		const counts = new Map<string, number>();
		consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): counts → ${counts}`);
		const t1 = Date.now();
		consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): t1 → ${t1}`);
		while (true) {
			if (round >= BracketSelectionRangeProvider._maxRounds) {
				resolve();
				break;
			}
			if (!pos) {
				resolve();
				break;
			}
			const bracket = model.bracketPairs.findNextBracket(pos);
			consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): bracket → ${bracket}`);
			if (!bracket) {
				resolve();
				break;
			}
			const d = Date.now() - t1;
			consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): d → ${d}`);
			if (d > BracketSelectionRangeProvider._maxDuration) {
				setTimeout(() => BracketSelectionRangeProvider._bracketsRightYield(resolve, round + 1, model, pos, ranges));
				break;
			}
			if (bracket.bracketInfo.isOpeningBracket) {
				const key = bracket.bracketInfo.bracketText;
				// wait for closing
				const val = counts.has(key) ? counts.get(key)! : 0;
				counts.set(key, val + 1);
			} else {
				const key = bracket.bracketInfo.getOpeningBrackets()[0].bracketText;
				consoleObservableLogger.warn(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): key → ${key}`);
				// process closing
				let val = counts.has(key) ? counts.get(key)! : 0;
				consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): val → ${val}`);
				val -= 1;
				counts.set(key, Math.max(0, val));
				if (val < 0) {
					let list = ranges.get(key);
					consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): list → ${list}`);
					if (!list) {
						list = new LinkedList();
						ranges.set(key, list);
					}
					list.push(bracket.range);
				}
			}
			pos = bracket.range.getEndPosition();
		}
		consoleObservableLogger.debug(`_bracketsRightYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges}): pos → ${pos}`);
	}

	private static _bracketsLeftYield(resolve: () => void, round: number, model: ITextModel, pos: Position, ranges: Map<string, LinkedList<Range>>, bucket: SelectionRange[]): void {
		const counts = new Map<string, number>();
		consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): counts → ${counts}`);
		const t1 = Date.now();
		consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): t1 → ${t1}`);
		while (true) {
			if (round >= BracketSelectionRangeProvider._maxRounds && ranges.size === 0) {
				resolve();
				break;
			}
			if (!pos) {
				resolve();
				break;
			}
			const bracket = model.bracketPairs.findPrevBracket(pos);
			consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): bracket → ${bracket}`);
			if (!bracket) {
				resolve();
				break;
			}
			const d = Date.now() - t1;
			consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): d → ${d}`);
			if (d > BracketSelectionRangeProvider._maxDuration) {
				setTimeout(() => BracketSelectionRangeProvider._bracketsLeftYield(resolve, round + 1, model, pos, ranges, bucket));
				break;
			}
			if (!bracket.bracketInfo.isOpeningBracket) {
				const key = bracket.bracketInfo.getOpeningBrackets()[0].bracketText;
				// wait for opening
				const val = counts.has(key) ? counts.get(key)! : 0;
				counts.set(key, val + 1);
			} else {
				const key = bracket.bracketInfo.bracketText;
				consoleObservableLogger.warn(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): key → ${key}`);
				// opening
				let val = counts.has(key) ? counts.get(key)! : 0;
				consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): val → ${val}`);
				val -= 1;
				counts.set(key, Math.max(0, val));
				if (val < 0) {
					const list = ranges.get(key);
					consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): list → ${list}`);
					if (list) {
						const closing = list.shift();
						consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): closing → ${closing}`);
						if (list.size === 0) {
							ranges.delete(key);
						}
						const innerBracket = Range.fromPositions(bracket.range.getEndPosition(), closing!.getStartPosition());
						consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): innerBracket → ${innerBracket}`);
						const outerBracket = Range.fromPositions(bracket.range.getStartPosition(), closing!.getEndPosition());
						consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): outerBracket → ${outerBracket}`);
						bucket.push({ range: innerBracket });
						bucket.push({ range: outerBracket });
						BracketSelectionRangeProvider._addBracketLeading(model, outerBracket, bucket);
					}
				}
			}
			pos = bracket.range.getStartPosition();
		}
		consoleObservableLogger.debug(`_bracketsLeftYield(resolve=${resolve},round=${round},model=${model},pos=${pos},ranges=${ranges},bucket=${bucket}): pos → ${pos}`);
	}

	private static _addBracketLeading(model: ITextModel, bracket: Range, bucket: SelectionRange[]): void {
		if (bracket.startLineNumber === bracket.endLineNumber) {
			consoleObservableLogger.debug(`>>> Entering _addBracketLeading(model=${model},bracket=${bracket},bucket=${bucket})`);
			consoleObservableLogger.debug(`<<< Exiting _addBracketLeading(model=${model},bracket=${bracket},bucket=${bucket})`);
			return;
		}
		// xxxxxxxx {
		//
		// }
		const startLine = bracket.startLineNumber;
		const column = model.getLineFirstNonWhitespaceColumn(startLine);
		if (column !== 0 && column !== bracket.startColumn) {
			bucket.push({ range: Range.fromPositions(new Position(startLine, column), bracket.getEndPosition()) });
			bucket.push({ range: Range.fromPositions(new Position(startLine, 1), bracket.getEndPosition()) });
		}

		// xxxxxxxx
		// {
		//
		// }
		const aboveLine = startLine - 1;
		if (aboveLine > 0) {
			const column = model.getLineFirstNonWhitespaceColumn(aboveLine);
			consoleObservableLogger.debug(`_addBracketLeading(model=${model},bracket=${bracket},bucket=${bucket}): column → ${column}`);
			if (column === bracket.startColumn && column !== model.getLineLastNonWhitespaceColumn(aboveLine)) {
				bucket.push({ range: Range.fromPositions(new Position(aboveLine, column), bracket.getEndPosition()) });
				bucket.push({ range: Range.fromPositions(new Position(aboveLine, 1), bracket.getEndPosition()) });
			}
		}
	}
}
