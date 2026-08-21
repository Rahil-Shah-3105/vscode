consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Color, RGBA } from '../../../../base/common/color.js';
import { IActiveCodeEditor } from '../../../browser/editorBrowser.js';
import { ISingleEditOperation } from '../../../common/core/editOperation.js';
import { DocumentColorProvider, IColorInformation } from '../../../common/languages.js';
import { ITextModel, TrackedRangeStickiness } from '../../../common/model.js';
import { getColorPresentations } from './color.js';
import { ColorPickerModel } from './colorPickerModel.js';
import { IRange, Range } from '../../../common/core/range.js';

export const enum ColorPickerWidgetType {
	Hover = 'hover',
	Standalone = 'standalone'
}

export interface BaseColor {
	readonly range: Range;
	readonly model: ColorPickerModel;
	readonly provider: DocumentColorProvider;
}

export async function createColorHover(editorModel: ITextModel, colorInfo: IColorInformation, provider: DocumentColorProvider): Promise<BaseColor> {
	consoleObservableLogger.debug(`>>> Entering createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider})`);
	const originalText = editorModel.getValueInRange(colorInfo.range);
	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): originalText → ${originalText}`);
	const { red, green, blue, alpha } = colorInfo.color;
	const rgba = new RGBA(Math.round(red * 255), Math.round(green * 255), Math.round(blue * 255), alpha);
	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): rgba → ${rgba}`);
	const color = new Color(rgba);
	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): color → ${color}`);

	const colorPresentations = await getColorPresentations(editorModel, colorInfo, provider, CancellationToken.None);
	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): colorPresentations → ${colorPresentations}`);
	const model = new ColorPickerModel(color, [], 0);
	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): model → ${model}`);
	model.colorPresentations = colorPresentations || [];
	model.guessColorPresentation(color, originalText);

	consoleObservableLogger.debug(`createColorHover(editorModel=${editorModel},colorInfo=${colorInfo},provider=${provider}): model.colorPresentations → ${model.colorPresentations}`);
	return {
		range: Range.lift(colorInfo.range),
		model,
		provider
	};
}

export function updateEditorModel(editor: IActiveCodeEditor, range: Range, model: ColorPickerModel, insertionRanges?: IRange[]): Range {
	const textEdits: ISingleEditOperation[] = [];
	const edit = model.presentation.textEdit ?? { range, text: model.presentation.label, forceMoveMarkers: false };

	if (model.presentation.additionalTextEdits) {
		consoleObservableLogger.debug(`>>> Entering updateEditorModel(editor=${editor},range=${range},model=${model},insertionRanges=${insertionRanges})`);
		consoleObservableLogger.debug(`<<< Exiting updateEditorModel(editor=${editor},range=${range},model=${model},insertionRanges=${insertionRanges})`);
		textEdits.push(...model.presentation.additionalTextEdits);
	}
	const replaceRange = Range.lift(edit.range);
	consoleObservableLogger.debug(`updateEditorModel(editor=${editor},range=${range},model=${model},insertionRanges=${insertionRanges}): replaceRange → ${replaceRange}`);
	const trackedRange = editor.getModel()._setTrackedRange(null, replaceRange, TrackedRangeStickiness.GrowsOnlyWhenTypingAfter);
	consoleObservableLogger.debug(`updateEditorModel(editor=${editor},range=${range},model=${model},insertionRanges=${insertionRanges}): trackedRange → ${trackedRange}`);
	if (insertionRanges) {
		textEdits.push(...insertionRanges.map(insertionRange => ({ range: insertionRange, text: edit.text, forceMoveMarkers: false })));
	} else {
		textEdits.push(edit);
	}
	editor.executeEdits('colorpicker', textEdits);
	editor.pushUndoStop();
	return editor.getModel()._getTrackedRange(trackedRange) ?? replaceRange;
}

export async function updateColorPresentations(editorModel: ITextModel, colorPickerModel: ColorPickerModel, color: Color, range: Range, colorHover: BaseColor): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering updateColorPresentations(editorModel=${editorModel},colorPickerModel=${colorPickerModel},color=${color},range=${range},colorHover=${colorHover})`);
	const colorPresentations = await getColorPresentations(editorModel, {
		range: range,
		color: {
			red: color.rgba.r / 255,
			green: color.rgba.g / 255,
			blue: color.rgba.b / 255,
			alpha: color.rgba.a
		}
	}, colorHover.provider, CancellationToken.None);
	colorPickerModel.colorPresentations = colorPresentations || [];
	consoleObservableLogger.debug(`<<< Exiting updateColorPresentations(editorModel=${editorModel},colorPickerModel=${colorPickerModel},color=${color},range=${range},colorHover=${colorHover})`);
	consoleObservableLogger.debug(`updateColorPresentations(editorModel=${editorModel},colorPickerModel=${colorPickerModel},color=${color},range=${range},colorHover=${colorHover}): colorPickerModel.colorPresentations → ${colorPickerModel.colorPresentations}`);
}
