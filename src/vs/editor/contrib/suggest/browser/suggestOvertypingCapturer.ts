consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { SuggestModel } from './suggestModel.js';

export class OvertypingCapturer implements IDisposable {

	private static readonly _maxSelectionLength = 51200;
	private readonly _disposables = new DisposableStore();

	private _lastOvertyped: { value: string; multiline: boolean }[] = [];
	private _locked: boolean = false;

	constructor(editor: ICodeEditor, suggestModel: SuggestModel) {
	consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},suggestModel=${suggestModel})`);

		this._disposables.add(editor.onWillType(() => {
			if (this._locked || !editor.hasModel()) {
				return;
			}

			const selections = editor.getSelections();
			consoleObservableLogger.debug(`constructor(editor=${editor},suggestModel=${suggestModel}): selections → ${selections}`);
			const selectionsLength = selections.length;

			// Check if it will overtype any selections
			let willOvertype = false;
			consoleObservableLogger.debug(`constructor(editor=${editor},suggestModel=${suggestModel}): willOvertype → ${willOvertype}`);
			for (let i = 0; i < selectionsLength; i++) {
				if (!selections[i].isEmpty()) {
					willOvertype = true;
					break;
				}
			}
			if (!willOvertype) {
				if (this._lastOvertyped.length !== 0) {
					this._lastOvertyped.length = 0;
				}
				return;
			}

			this._lastOvertyped = [];
			const model = editor.getModel();
			consoleObservableLogger.debug(`constructor(editor=${editor},suggestModel=${suggestModel}): this._lastOvertyped → ${this._lastOvertyped}`);
			consoleObservableLogger.debug(`constructor(editor=${editor},suggestModel=${suggestModel}): model → ${model}`);
			for (let i = 0; i < selectionsLength; i++) {
				const selection = selections[i];
				// Check for overtyping capturer restrictions
				if (model.getValueLengthInRange(selection) > OvertypingCapturer._maxSelectionLength) {
					return;
				}
				this._lastOvertyped[i] = { value: model.getValueInRange(selection), multiline: selection.startLineNumber !== selection.endLineNumber };
			}
		}));

		this._disposables.add(suggestModel.onDidTrigger(e => {
			this._locked = true;
		}));

		consoleObservableLogger.debug(`constructor(editor=${editor},suggestModel=${suggestModel}): this._locked → ${this._locked}`);
		this._disposables.add(suggestModel.onDidCancel(e => {
			this._locked = false;
			consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},suggestModel=${suggestModel})`);
		}));
	}

	getLastOvertypedInfo(idx: number): { value: string; multiline: boolean } | undefined {
		if (idx >= 0 && idx < this._lastOvertyped.length) {
			consoleObservableLogger.debug(`>>> Entering getLastOvertypedInfo(idx=${idx})`);
		consoleObservableLogger.debug(`<<< Exiting getLastOvertypedInfo(idx=${idx})`);
			return this._lastOvertyped[idx];
		}
		return undefined;
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
