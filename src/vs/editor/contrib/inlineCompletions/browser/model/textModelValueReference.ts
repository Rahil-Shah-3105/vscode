consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { URI } from '../../../../../base/common/uri.js';
import { Position } from '../../../../common/core/position.js';
import { Range } from '../../../../common/core/range.js';
import { AbstractText } from '../../../../common/core/text/abstractText.js';
import { TextLength } from '../../../../common/core/text/textLength.js';
import { ITextModel } from '../../../../common/model.js';

/**
 * An immutable view of a text model at a specific version.
 * Like TextModelText but throws if the underlying model has changed.
 * This ensures data read from the reference is consistent with
 * the version at construction time.
 */
export class TextModelValueReference extends AbstractText {
	private readonly _version: number;

	static snapshot(textModel: ITextModel): TextModelValueReference {
		consoleObservableLogger.debug(`>>> Entering snapshot(textModel=${textModel})`);
		consoleObservableLogger.debug(`<<< Exiting snapshot(textModel=${textModel})`);
		return new TextModelValueReference(textModel);
	}

	private constructor(private readonly _textModel: ITextModel) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(ITextModel=${ITextModel})`);
		this._version = _textModel.getVersionId();
		consoleObservableLogger.debug(`<<< Exiting constructor(ITextModel=${ITextModel})`);
	}

	get uri(): URI {
		return this._textModel.uri;
	}

	get version(): number {
		return this._version;
	}

	private _assertValid(): void {
		if (this._textModel.getVersionId() !== this._version) {
			consoleObservableLogger.debug('>>> Entering _assertValid()');
			onUnexpectedError(new Error(`TextModel has changed: expected version ${this._version}, got ${this._textModel.getVersionId()}`));
			consoleObservableLogger.debug('<<< Exiting _assertValid()');
			// TODO: throw here!
		}
	}

	targets(textModel: ITextModel): boolean {
		consoleObservableLogger.debug(`>>> Entering targets(textModel=${textModel})`);
		consoleObservableLogger.debug(`<<< Exiting targets(textModel=${textModel})`);
		return this._textModel.uri.toString() === textModel.uri.toString();
	}

	override getValueOfRange(range: Range): string {
		consoleObservableLogger.debug(`>>> Entering getValueOfRange(range=${range})`);
		this._assertValid();
		consoleObservableLogger.debug(`<<< Exiting getValueOfRange(range=${range})`);
		return this._textModel.getValueInRange(range);
	}

	override getLineLength(lineNumber: number): number {
		consoleObservableLogger.debug(`>>> Entering getLineLength(lineNumber=${lineNumber})`);
		this._assertValid();
		consoleObservableLogger.debug(`<<< Exiting getLineLength(lineNumber=${lineNumber})`);
		return this._textModel.getLineLength(lineNumber);
	}

	get length(): TextLength {
		this._assertValid();
		const lastLineNumber = this._textModel.getLineCount();
		const lastLineLen = this._textModel.getLineLength(lastLineNumber);
		return new TextLength(lastLineNumber - 1, lastLineLen);
	}

	getEOL(): string {
		consoleObservableLogger.debug('>>> Entering getEOL()');
		this._assertValid();
		consoleObservableLogger.debug('<<< Exiting getEOL()');
		return this._textModel.getEOL();
	}

	getPositionAt(offset: number): Position {
		consoleObservableLogger.debug(`>>> Entering getPositionAt(offset=${offset})`);
		this._assertValid();
		consoleObservableLogger.debug(`<<< Exiting getPositionAt(offset=${offset})`);
		return this._textModel.getPositionAt(offset);
	}

	getValueInRange(range: Range): string {
		consoleObservableLogger.debug(`>>> Entering getValueInRange(range=${range})`);
		this._assertValid();
		consoleObservableLogger.debug(`<<< Exiting getValueInRange(range=${range})`);
		return this._textModel.getValueInRange(range);
	}

	getVersionId(): number {
		consoleObservableLogger.debug('>>> Entering getVersionId()');
		consoleObservableLogger.debug('<<< Exiting getVersionId()');
		return this._version;
	}

	dangerouslyGetUnderlyingModel(): ITextModel {
		consoleObservableLogger.debug('>>> Entering dangerouslyGetUnderlyingModel()');
		consoleObservableLogger.debug('<<< Exiting dangerouslyGetUnderlyingModel()');
		return this._textModel;
	}
}
