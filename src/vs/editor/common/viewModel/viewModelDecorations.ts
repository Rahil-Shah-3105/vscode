consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../base/common/lifecycle.js';
import { Range } from '../core/range.js';
import { IEditorConfiguration } from '../config/editorConfiguration.js';
import { ITextModel } from '../model.js';
import { IViewModelLines } from './viewModelLines.js';
import { ViewModelDecoration } from './viewModelDecoration.js';
import { IViewDecorationsCollection, IInlineModelDecorationsComputerContext, InlineModelDecorationsComputer } from './inlineDecorations.js';
import { ICoordinatesConverter } from '../coordinatesConverter.js';
import { filterFontDecorations, filterValidationDecorations } from '../config/editorOptions.js';

export class ViewModelDecorations implements IDisposable {

	private readonly editorId: number;
	private readonly configuration: IEditorConfiguration;
	private readonly _linesCollection: IViewModelLines;

	private readonly _inlineDecorationsComputer: InlineModelDecorationsComputer;

	private _cachedModelDecorationsResolver: IViewDecorationsCollection | null;
	private _cachedModelDecorationsResolverViewRange: Range | null;

	constructor(editorId: number, model: ITextModel, configuration: IEditorConfiguration, linesCollection: IViewModelLines, coordinatesConverter: ICoordinatesConverter) {
		consoleObservableLogger.debug(`>>> Entering constructor(editorId=${editorId},model=${model},configuration=${configuration},linesCollection=${linesCollection},coordinatesConverter=${coordinatesConverter})`);
		this.editorId = editorId;
		this.configuration = configuration;
		consoleObservableLogger.debug(`constructor(editorId=${editorId},model=${model},configuration=${configuration},linesCollection=${linesCollection},coordinatesConverter=${coordinatesConverter}): this.editorId → ${this.editorId}`);
		this._linesCollection = linesCollection;
		const context: IInlineModelDecorationsComputerContext = {
			getModelDecorations: (viewRange: Range, onlyMinimapDecorations: boolean, onlyMarginDecorations: boolean) => this._linesCollection.getDecorationsInRange(viewRange, this.editorId, filterValidationDecorations(this.configuration.options), filterFontDecorations(this.configuration.options), onlyMinimapDecorations, onlyMarginDecorations)
		};
		this._inlineDecorationsComputer = new InlineModelDecorationsComputer(context, model, coordinatesConverter);
		consoleObservableLogger.debug(`constructor(editorId=${editorId},model=${model},configuration=${configuration},linesCollection=${linesCollection},coordinatesConverter=${coordinatesConverter}): this.configuration → ${this.configuration}`);
		consoleObservableLogger.debug(`constructor(editorId=${editorId},model=${model},configuration=${configuration},linesCollection=${linesCollection},coordinatesConverter=${coordinatesConverter}): this._linesCollection → ${this._linesCollection}`);
		this._cachedModelDecorationsResolver = null;
		this._cachedModelDecorationsResolverViewRange = null;
	}

	private _clearCachedModelDecorationsResolver(): void {
		consoleObservableLogger.debug('>>> Entering _clearCachedModelDecorationsResolver()');
		this._cachedModelDecorationsResolver = null;
		this._cachedModelDecorationsResolverViewRange = null;
		consoleObservableLogger.debug(`_clearCachedModelDecorationsResolver(): this._cachedModelDecorationsResolverViewRange → ${this._cachedModelDecorationsResolverViewRange}`);
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._inlineDecorationsComputer.reset();
		this._clearCachedModelDecorationsResolver();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._inlineDecorationsComputer.reset();
		this._clearCachedModelDecorationsResolver();
		consoleObservableLogger.debug('<<< Exiting reset()');
	}

	public onModelDecorationsChanged(): void {
		consoleObservableLogger.debug('>>> Entering onModelDecorationsChanged()');
		this._inlineDecorationsComputer.onModelDecorationsChanged();
		this._clearCachedModelDecorationsResolver();
		consoleObservableLogger.debug('<<< Exiting onModelDecorationsChanged()');
	}

	public onLineMappingChanged(): void {
		consoleObservableLogger.debug('>>> Entering onLineMappingChanged()');
		this._inlineDecorationsComputer.onLineMappingChanged();

		this._clearCachedModelDecorationsResolver();
		consoleObservableLogger.debug('<<< Exiting onLineMappingChanged()');
	}

	public getMinimapDecorationsInRange(range: Range): ViewModelDecoration[] {
		consoleObservableLogger.debug(`>>> Entering getMinimapDecorationsInRange(range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting getMinimapDecorationsInRange(range=${range})`);
		return this._inlineDecorationsComputer.getDecorations(range, true, false).decorations;
	}

	public getDecorationsViewportData(viewRange: Range): IViewDecorationsCollection {
		let cacheIsValid = (this._cachedModelDecorationsResolver !== null);
		consoleObservableLogger.debug(`getDecorationsViewportData(viewRange=${viewRange}): cacheIsValid → ${cacheIsValid}`);
		cacheIsValid = cacheIsValid && (viewRange.equalsRange(this._cachedModelDecorationsResolverViewRange));
		if (!cacheIsValid) {
			consoleObservableLogger.debug(`>>> Entering getDecorationsViewportData(viewRange=${viewRange})`);
			this._cachedModelDecorationsResolver = this._inlineDecorationsComputer.getDecorations(viewRange, false, false);
			this._cachedModelDecorationsResolverViewRange = viewRange;
		}
		consoleObservableLogger.debug(`getDecorationsViewportData(viewRange=${viewRange}): this._cachedModelDecorationsResolverViewRange → ${this._cachedModelDecorationsResolverViewRange}`);
		return this._cachedModelDecorationsResolver!;
	}

	public getDecorationsOnLine(lineNumber: number, onlyMinimapDecorations: boolean = false, onlyMarginDecorations: boolean = false): IViewDecorationsCollection {
		consoleObservableLogger.debug(`>>> Entering getDecorationsOnLine(lineNumber=${lineNumber},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
		const range = new Range(lineNumber, this._linesCollection.getViewLineMinColumn(lineNumber), lineNumber, this._linesCollection.getViewLineMaxColumn(lineNumber));
		consoleObservableLogger.debug(`getDecorationsOnLine(lineNumber=${lineNumber},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations}): range → ${range}`);
		consoleObservableLogger.debug(`<<< Exiting getDecorationsOnLine(lineNumber=${lineNumber},onlyMinimapDecorations=${onlyMinimapDecorations},onlyMarginDecorations=${onlyMarginDecorations})`);
		return this._inlineDecorationsComputer.getDecorations(range, onlyMinimapDecorations, onlyMarginDecorations);
	}
}
