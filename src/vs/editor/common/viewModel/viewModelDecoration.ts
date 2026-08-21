consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IModelDecoration, IModelDecorationOptions, ITextModel } from '../model.js';
import { Range } from '../core/range.js';
import { StandardTokenType } from '../encodedTokenAttributes.js';

export class ViewModelDecoration {
	_viewModelDecorationBrand: void = undefined;

	public readonly range: Range;
	public readonly options: IModelDecorationOptions;

	constructor(range: Range, options: IModelDecorationOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(range=${range},options=${options})`);
		this.range = range;
		this.options = options;
	}
}

export function isModelDecorationVisible(model: ITextModel, decoration: IModelDecoration): boolean {
	if (decoration.options.hideInCommentTokens && isModelDecorationInComment(model, decoration)) {
		consoleObservableLogger.debug(`>>> Entering isModelDecorationVisible(model=${model},decoration=${decoration})`);
		consoleObservableLogger.debug(`>>> Entering isModelDecorationInComment(model=${model},decoration=${decoration})`);
		consoleObservableLogger.debug(`<<< Exiting isModelDecorationInComment(model=${model},decoration=${decoration})`);
		consoleObservableLogger.debug(`<<< Exiting isModelDecorationVisible(model=${model},decoration=${decoration})`);
		return false;
	}

	if (decoration.options.hideInStringTokens && isModelDecorationInString(model, decoration)) {
		consoleObservableLogger.debug(`>>> Entering isModelDecorationInString(model=${model},decoration=${decoration})`);
		consoleObservableLogger.debug(`<<< Exiting isModelDecorationInString(model=${model},decoration=${decoration})`);
		return false;
	}

	return true;
}

export function isModelDecorationInComment(model: ITextModel, decoration: IModelDecoration): boolean {
	consoleObservableLogger.debug(`>>> Entering isModelDecorationInComment(model=${model},decoration=${decoration})`);
	consoleObservableLogger.debug(`<<< Exiting isModelDecorationInComment(model=${model},decoration=${decoration})`);
	return testTokensInRange(
		model,
		decoration.range,
		(tokenType) => tokenType === StandardTokenType.Comment
	);
}

export function isModelDecorationInString(model: ITextModel, decoration: IModelDecoration): boolean {
	consoleObservableLogger.debug(`>>> Entering isModelDecorationInString(model=${model},decoration=${decoration})`);
	consoleObservableLogger.debug(`<<< Exiting isModelDecorationInString(model=${model},decoration=${decoration})`);
	return testTokensInRange(
		model,
		decoration.range,
		(tokenType) => tokenType === StandardTokenType.String
	);
}

/**
 * Calls the callback for every token that intersects the range.
 * If the callback returns `false`, iteration stops and `false` is returned.
 * Otherwise, `true` is returned.
 */
function testTokensInRange(model: ITextModel, range: Range, callback: (tokenType: StandardTokenType) => boolean): boolean {
	for (let lineNumber = range.startLineNumber; lineNumber <= range.endLineNumber; lineNumber++) {
		const lineTokens = model.tokenization.getLineTokens(lineNumber);
		const isFirstLine = lineNumber === range.startLineNumber;
		const isEndLine = lineNumber === range.endLineNumber;

		let tokenIdx = isFirstLine ? lineTokens.findTokenIndexAtOffset(range.startColumn - 1) : 0;
		while (tokenIdx < lineTokens.getCount()) {
			if (isEndLine) {
				const startOffset = lineTokens.getStartOffset(tokenIdx);
				consoleObservableLogger.debug(`testTokensInRange(model=${model},range=${range},callback=${callback}): startOffset → ${startOffset}`);
				if (startOffset > range.endColumn - 1) {
					break;
				}
			}

			const callbackResult = callback(lineTokens.getStandardTokenType(tokenIdx));
			consoleObservableLogger.debug(`testTokensInRange(model=${model},range=${range},callback=${callback}): callbackResult → ${callbackResult}`);
			if (!callbackResult) {
				return false;
			}
			tokenIdx++;
		}
	}
	return true;
}

