/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { illegalArgument } from '../../../base/common/errors.js';
import { MainThreadNotebookEditorsShape } from './extHost.protocol.js';
import * as extHostConverter from './extHostTypeConverters.js';
import * as extHostTypes from './extHostTypes.js';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { ExtHostNotebookDocument } from './extHostNotebookDocument.js';
import { NotebookRange } from './extHostTypes.js';

export class ExtHostNotebookEditor {

	public static readonly apiEditorsToExtHost = new WeakMap<vscode.NotebookEditor, ExtHostNotebookEditor>();

	private _visible: boolean = false;

	private _editor?: vscode.NotebookEditor;

	constructor(
		readonly id: string,
		private readonly _proxy: MainThreadNotebookEditorsShape,
		readonly notebookData: ExtHostNotebookDocument,
		private _visibleRanges: vscode.NotebookRange[],
		private _selections: vscode.NotebookRange[],
		private _viewColumn: vscode.ViewColumn | undefined,
		private readonly viewType: string
	) { }

	get apiEditor(): vscode.NotebookEditor {
		if (!this._editor) {
			const that = this;
			this._editor = {
				get notebook() {
					consoleObservableLogger.debug('>>> Entering notebook()');
					consoleObservableLogger.debug('<<< Exiting notebook()');
					return that.notebookData.apiNotebook;
				},
				get selection() {
					consoleObservableLogger.debug('>>> Entering selection()');
					consoleObservableLogger.debug('<<< Exiting selection()');
					return that._selections[0];
				},
				set selection(selection: vscode.NotebookRange) {
					this.selections = [selection];
				},
				get selections() {
					consoleObservableLogger.debug('>>> Entering selections()');
					consoleObservableLogger.debug('<<< Exiting selections()');
					return that._selections;
				},
				set selections(value: vscode.NotebookRange[]) {
					if (!Array.isArray(value) || !value.every(extHostTypes.NotebookRange.isNotebookRange)) {
						throw illegalArgument('selections');
					}
					that._selections = value.length === 0 ? [new NotebookRange(0, 0)] : value;
					that._trySetSelections(that._selections);
				},
				get visibleRanges() {
					consoleObservableLogger.debug('>>> Entering visibleRanges()');
					consoleObservableLogger.debug('<<< Exiting visibleRanges()');
					return that._visibleRanges;
				},
				revealRange(range, revealType) {
					consoleObservableLogger.debug(`>>> Entering revealRange(range=${range},revealType=${revealType})`);
					that._proxy.$tryRevealRange(
						that.id,
						extHostConverter.NotebookRange.from(range),
						revealType ?? extHostTypes.NotebookEditorRevealType.Default
					);
					consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range},revealType=${revealType})`);
				},
				get viewColumn() {
					consoleObservableLogger.debug('>>> Entering viewColumn()');
					consoleObservableLogger.debug('<<< Exiting viewColumn()');
					return that._viewColumn;
				},
				get replOptions() {
					consoleObservableLogger.debug('>>> Entering replOptions()');
					if (that.viewType === 'repl') {
					consoleObservableLogger.debug('<<< Exiting replOptions()');
						return { appendIndex: this.notebook.cellCount - 1 };
					}
					return undefined;
				},
				[Symbol.for('debug.description')]() {
					return `NotebookEditor(${this.notebook.uri.toString()})`;
				}
			};

			ExtHostNotebookEditor.apiEditorsToExtHost.set(this._editor, this);
		}
		return this._editor;
	}

	get visible(): boolean {
		return this._visible;
	}

	_acceptVisibility(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering _acceptVisibility(value=${value})`);
		consoleObservableLogger.debug(`_acceptVisibility(value=${value}): this._visible → ${this._visible}`);
		this._visible = value;
	}

	_acceptVisibleRanges(value: vscode.NotebookRange[]): void {
		consoleObservableLogger.debug(`>>> Entering _acceptVisibleRanges(value=${value})`);
		consoleObservableLogger.debug(`_acceptVisibleRanges(value=${value}): this._visibleRanges → ${this._visibleRanges}`);
		this._visibleRanges = value;
	}

	_acceptSelections(selections: vscode.NotebookRange[]): void {
		consoleObservableLogger.debug(`>>> Entering _acceptSelections(selections=${selections})`);
		consoleObservableLogger.debug(`_acceptSelections(selections=${selections}): this._selections → ${this._selections}`);
		this._selections = selections;
	}

	private _trySetSelections(value: vscode.NotebookRange[]): void {
		consoleObservableLogger.debug(`>>> Entering _trySetSelections(value=${value})`);
		this._proxy.$trySetSelections(this.id, value.map(extHostConverter.NotebookRange.from));
		consoleObservableLogger.debug(`<<< Exiting _trySetSelections(value=${value})`);
	}

	_acceptViewColumn(value: vscode.ViewColumn | undefined) {
		consoleObservableLogger.debug(`>>> Entering _acceptViewColumn(value=${value})`);
		this._viewColumn = value;
		consoleObservableLogger.debug(`<<< Exiting _acceptViewColumn(value=${value})`);
	}
}
