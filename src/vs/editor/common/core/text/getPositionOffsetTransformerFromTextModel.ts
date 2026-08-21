consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITextModel } from '../../model.js';
import { Position } from '../position.js';
import { PositionOffsetTransformerBase } from './positionToOffset.js';

export function getPositionOffsetTransformerFromTextModel(textModel: ITextModel): PositionOffsetTransformerBase {
	consoleObservableLogger.debug(`>>> Entering getPositionOffsetTransformerFromTextModel(textModel=${textModel})`);
	consoleObservableLogger.debug(`<<< Exiting getPositionOffsetTransformerFromTextModel(textModel=${textModel})`);
	return new PositionOffsetTransformerWithTextModel(textModel);
}

class PositionOffsetTransformerWithTextModel extends PositionOffsetTransformerBase {
	constructor(private readonly _textModel: ITextModel) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(ITextModel=${ITextModel})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(ITextModel=${ITextModel})`);
	}

	override getOffset(position: Position): number {
		consoleObservableLogger.debug(`>>> Entering getOffset(position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getOffset(position=${position})`);
		return this._textModel.getOffsetAt(position);
	}

	override getPosition(offset: number): Position {
		consoleObservableLogger.debug(`>>> Entering getPosition(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting getPosition(offset=${offset})`);
		return this._textModel.getPositionAt(offset);
	}
}
