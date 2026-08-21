consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Range } from '../core/range.js';
import { AbstractText } from '../core/text/abstractText.js';
import { TextLength } from '../core/text/textLength.js';
import { ITextModel } from '../model.js';

export class TextModelText extends AbstractText {
	constructor(private readonly _textModel: ITextModel) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(ITextModel=${ITextModel})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(ITextModel=${ITextModel})`);
	}

	override getValueOfRange(range: Range): string {
		consoleObservableLogger.debug(`>>> Entering getValueOfRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting getValueOfRange(range=${range})`);
		return this._textModel.getValueInRange(range);
	}

	override getLineLength(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineLength(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineLength(lineNumber=${lineNumber})`);
		return this._textModel.getLineLength(lineNumber);
	}

	get length(): TextLength {
		const lastLineNumber = this._textModel.getLineCount();
		const lastLineLen = this._textModel.getLineLength(lastLineNumber);
		return new TextLength(lastLineNumber - 1, lastLineLen);
	}
}
