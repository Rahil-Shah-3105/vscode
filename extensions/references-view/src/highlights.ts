/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { SymbolItemEditorHighlights } from './references-view';

export class EditorHighlights<T> {

	private readonly _decorationType: vscode.TextEditorDecorationType;

	private readonly disposables: vscode.Disposable[] = [];
	private readonly _ignore = new Set<string>();

	constructor(private readonly _view: vscode.TreeView<T>, private readonly _delegate: SymbolItemEditorHighlights<T>) {
		logger.debug('>>> Entering constructor()');
		this._decorationType = vscode.window.createTextEditorDecorationType({
			backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
			rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
			overviewRulerLane: vscode.OverviewRulerLane.Center,
			overviewRulerColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
		});
		this.disposables.push(
			this._decorationType,
			vscode.workspace.onDidChangeTextDocument(e => this._ignore.add(e.document.uri.toString())),
			vscode.window.onDidChangeActiveTextEditor(() => _view.visible && this.update()),
			_view.onDidChangeVisibility(e => e.visible ? this._show() : this._hide()),
			_view.onDidChangeSelection(() => {
				if (_view.visible) {
					this.update();
				}
			})
		);
		this._show();
		logger.debug('<<< Exiting constructor()');
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		vscode.Disposable.from(...this.disposables).dispose();
		logger.debug('<<< Exiting dispose()');
	}

	private _show(): void {
		const { activeTextEditor: editor } = vscode.window;
		if (!editor || !editor.viewColumn) {
			logger.debug('>>> Entering _show()');
			logger.debug('<<< Exiting _show()');
			return;
		}
		if (this._ignore.has(editor.document.uri.toString())) {
			return;
		}
		const [anchor] = this._view.selection;
		if (!anchor) {
			return;
		}
		const ranges = this._delegate.getEditorHighlights(anchor, editor.document.uri);
		logger.debug(`_show(): ranges → ${ranges}`);
		if (ranges) {
			editor.setDecorations(this._decorationType, ranges);
		}
	}

	private _hide(): void {
		for (const editor of vscode.window.visibleTextEditors) {
			logger.debug('>>> Entering _hide()');
			editor.setDecorations(this._decorationType, []);
			logger.debug('<<< Exiting _hide()');
		}
	}

	update(): void {
		logger.debug('>>> Entering update()');
		this._hide();
		this._show();
		logger.debug('<<< Exiting update()');
	}
}
