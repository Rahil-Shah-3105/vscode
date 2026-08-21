consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ICodeEditor, IEditorMouseEvent } from '../../../../browser/editorBrowser.js';
import { EditorOption } from '../../../../common/config/editorOptions.js';
import { Range } from '../../../../common/core/range.js';
import { IEditorContribution } from '../../../../common/editorCommon.js';
import { ContentHoverController } from '../../../hover/browser/contentHoverController.js';
import { HoverStartMode, HoverStartSource } from '../../../hover/browser/hoverOperation.js';
import { isOnColorDecorator } from './hoverColorPicker.js';

export class HoverColorPickerContribution extends Disposable implements IEditorContribution {

	public static readonly ID: string = 'editor.contrib.colorContribution';

	static readonly RECOMPUTE_TIME = 1000; // ms

	constructor(private readonly _editor: ICodeEditor,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor})`);
		this._register(_editor.onMouseDown((e) => this.onMouseDown(e)));
		consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor})`);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private onMouseDown(mouseEvent: IEditorMouseEvent) {
	consoleObservableLogger.debug(`>>> Entering onMouseDown(mouseEvent=${mouseEvent})`);

		const colorDecoratorsActivatedOn = this._editor.getOption(EditorOption.colorDecoratorsActivatedOn);
		consoleObservableLogger.debug(`onMouseDown(mouseEvent=${mouseEvent}): colorDecoratorsActivatedOn → ${colorDecoratorsActivatedOn}`);
		if (colorDecoratorsActivatedOn !== 'click' && colorDecoratorsActivatedOn !== 'clickAndHover') {
			return;
		}
		if (!isOnColorDecorator(mouseEvent)) {
			return;
		}
		const hoverController = this._editor.getContribution<ContentHoverController>(ContentHoverController.ID);
		consoleObservableLogger.debug(`onMouseDown(mouseEvent=${mouseEvent}): hoverController → ${hoverController}`);
		if (!hoverController) {
			return;
		}
		if (hoverController.isColorPickerVisible) {
			return;
		}
		const targetRange = mouseEvent.target.range;
		if (!targetRange) {
			return;
		}
		const range = new Range(targetRange.startLineNumber, targetRange.startColumn + 1, targetRange.endLineNumber, targetRange.endColumn + 1);
		hoverController.showContentHover(range, HoverStartMode.Immediate, HoverStartSource.Click, false);
		consoleObservableLogger.debug(`onMouseDown(mouseEvent=${mouseEvent}): range → ${range}`);
	}
}
