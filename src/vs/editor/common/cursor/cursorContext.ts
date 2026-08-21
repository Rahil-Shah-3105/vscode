consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITextModel } from '../model.js';
import { CursorConfiguration, ICursorSimpleModel } from '../cursorCommon.js';
import { ICoordinatesConverter } from '../coordinatesConverter.js';

export class CursorContext {
	_cursorContextBrand: void = undefined;

	public readonly model: ITextModel;
	public readonly viewModel: ICursorSimpleModel;
	public readonly coordinatesConverter: ICoordinatesConverter;
	public readonly cursorConfig: CursorConfiguration;

	constructor(model: ITextModel, viewModel: ICursorSimpleModel, coordinatesConverter: ICoordinatesConverter, cursorConfig: CursorConfiguration) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},viewModel=${viewModel},coordinatesConverter=${coordinatesConverter},cursorConfig=${cursorConfig})`);
		this.model = model;
		this.viewModel = viewModel;
		consoleObservableLogger.debug(`constructor(model=${model},viewModel=${viewModel},coordinatesConverter=${coordinatesConverter},cursorConfig=${cursorConfig}): this.model → ${this.model}`);
		consoleObservableLogger.debug(`constructor(model=${model},viewModel=${viewModel},coordinatesConverter=${coordinatesConverter},cursorConfig=${cursorConfig}): this.cursorConfig → ${this.cursorConfig}`);
		this.coordinatesConverter = coordinatesConverter;
		this.cursorConfig = cursorConfig;
	}
}
