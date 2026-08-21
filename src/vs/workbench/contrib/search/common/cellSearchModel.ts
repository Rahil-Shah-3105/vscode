consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { Range } from '../../../../editor/common/core/range.js';
import { DefaultEndOfLine, FindMatch, IReadonlyTextBuffer } from '../../../../editor/common/model.js';
import { PieceTreeTextBufferBuilder } from '../../../../editor/common/model/pieceTreeTextBuffer/pieceTreeTextBufferBuilder.js';
import { SearchParams } from '../../../../editor/common/model/textModelSearch.js';

interface RawOutputFindMatch {
	textBuffer: IReadonlyTextBuffer;
	matches: FindMatch[];
}

export class CellSearchModel extends Disposable {
	private _outputTextBuffers: IReadonlyTextBuffer[] | undefined = undefined;
	constructor(readonly _source: string, private _inputTextBuffer: IReadonlyTextBuffer | undefined, private _outputs: string[]) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},undefined=${undefined},string=${string})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},undefined=${undefined},string=${string})`);
	}

	private _getFullModelRange(buffer: IReadonlyTextBuffer): Range {
		consoleObservableLogger.debug(`>>> Entering _getFullModelRange(buffer=${buffer})`);
		const lineCount = buffer.getLineCount();
		consoleObservableLogger.debug(`_getFullModelRange(buffer=${buffer}): lineCount → ${lineCount}`);
		consoleObservableLogger.debug(`<<< Exiting _getFullModelRange(buffer=${buffer})`);
		return new Range(1, 1, lineCount, this._getLineMaxColumn(buffer, lineCount));
	}

	private _getLineMaxColumn(buffer: IReadonlyTextBuffer, lineNumber: number): number {
		if (lineNumber < 1 || lineNumber > buffer.getLineCount()) {
			consoleObservableLogger.debug(`>>> Entering _getLineMaxColumn(buffer=${buffer},lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting _getLineMaxColumn(buffer=${buffer},lineNumber=${lineNumber})`);
			throw new Error('Illegal value for lineNumber');
		}
		return buffer.getLineLength(lineNumber) + 1;
	}

	get inputTextBuffer(): IReadonlyTextBuffer {
		if (!this._inputTextBuffer) {
			const builder = new PieceTreeTextBufferBuilder();
			builder.acceptChunk(this._source);
			const bufferFactory = builder.finish(true);
			const { textBuffer, disposable } = bufferFactory.create(DefaultEndOfLine.LF);
			this._inputTextBuffer = textBuffer;
			this._register(disposable);
		}

		return this._inputTextBuffer;
	}

	get outputTextBuffers(): IReadonlyTextBuffer[] {
		if (!this._outputTextBuffers) {
			this._outputTextBuffers = this._outputs.map((output) => {
				const builder = new PieceTreeTextBufferBuilder();
				builder.acceptChunk(output);
				const bufferFactory = builder.finish(true);
				const { textBuffer, disposable } = bufferFactory.create(DefaultEndOfLine.LF);
				this._register(disposable);
				return textBuffer;
			});
		}
		return this._outputTextBuffers;
	}

	findInInputs(target: string): FindMatch[] {
		const searchParams = new SearchParams(target, false, false, null);
		consoleObservableLogger.debug(`findInInputs(target=${target}): searchParams → ${searchParams}`);
		const searchData = searchParams.parseSearchRequest();
		consoleObservableLogger.debug(`findInInputs(target=${target}): searchData → ${searchData}`);
		if (!searchData) {
			consoleObservableLogger.debug(`>>> Entering findInInputs(target=${target})`);
			return [];
		}
		const fullInputRange = this._getFullModelRange(this.inputTextBuffer);
		consoleObservableLogger.debug(`findInInputs(target=${target}): fullInputRange → ${fullInputRange}`);
		return this.inputTextBuffer.findMatchesLineByLine(fullInputRange, searchData, true, 5000);
	}

	findInOutputs(target: string): RawOutputFindMatch[] {
		const searchParams = new SearchParams(target, false, false, null);
		consoleObservableLogger.debug(`findInOutputs(target=${target}): searchParams → ${searchParams}`);
		const searchData = searchParams.parseSearchRequest();
		consoleObservableLogger.debug(`findInOutputs(target=${target}): searchData → ${searchData}`);
		if (!searchData) {
			consoleObservableLogger.debug(`>>> Entering findInOutputs(target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting findInOutputs(target=${target})`);
			return [];
		}
		return this.outputTextBuffers.map(buffer => {
			const matches = buffer.findMatchesLineByLine(
				this._getFullModelRange(buffer),
				searchData,
				true,
				5000
			);
			if (matches.length === 0) {
				return undefined;
			}
			return {
				textBuffer: buffer,
				matches
			};
		}).filter((item): item is RawOutputFindMatch => !!item);
	}
}
