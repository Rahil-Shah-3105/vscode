/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { SymbolItemNavigation } from './references-view';
import { ContextKey } from './utils';

export class Navigation {

	private readonly _disposables: vscode.Disposable[] = [];
	private readonly _ctxCanNavigate = new ContextKey<boolean>('references-view.canNavigate');

	private _delegate?: SymbolItemNavigation<unknown>;

	constructor(private readonly _view: vscode.TreeView<unknown>) {
		logger.debug('>>> Entering constructor()');
		this._disposables.push(
			vscode.commands.registerCommand('references-view.next', () => this.next(false)),
			vscode.commands.registerCommand('references-view.prev', () => this.previous(false)),
		);
		logger.debug('<<< Exiting constructor()');
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		vscode.Disposable.from(...this._disposables).dispose();
		logger.debug('<<< Exiting dispose()');
	}

	update(delegate: SymbolItemNavigation<unknown> | undefined) {
		logger.debug(`>>> Entering update(delegate=${delegate})`);
		this._delegate = delegate;
		this._ctxCanNavigate.set(Boolean(this._delegate));
	}

	private _anchor(): undefined | unknown {
		if (!this._delegate) {
			logger.debug('>>> Entering _anchor()');
			logger.debug('<<< Exiting _anchor()');
			return undefined;
		}
		const [sel] = this._view.selection;
		if (sel) {
			return sel;
		}
		if (!vscode.window.activeTextEditor) {
			return undefined;
		}
		return this._delegate.nearest(vscode.window.activeTextEditor.document.uri, vscode.window.activeTextEditor.selection.active);
	}

	private _open(loc: vscode.Location, preserveFocus: boolean) {
		logger.debug(`>>> Entering _open(loc=${loc},preserveFocus=${preserveFocus})`);
		vscode.commands.executeCommand('vscode.open', loc.uri, {
			selection: new vscode.Selection(loc.range.start, loc.range.start),
			preserveFocus
		});
		logger.debug(`<<< Exiting _open(loc=${loc},preserveFocus=${preserveFocus})`);
	}

	previous(preserveFocus: boolean): void {
		if (!this._delegate) {
			logger.debug(`>>> Entering previous(preserveFocus=${preserveFocus})`);
			logger.debug(`<<< Exiting previous(preserveFocus=${preserveFocus})`);
			return;
		}
		const item = this._anchor();
		logger.debug(`previous(preserveFocus=${preserveFocus}): item → ${item}`);
		if (!item) {
			return;
		}
		const newItem = this._delegate.previous(item);
		logger.debug(`previous(preserveFocus=${preserveFocus}): newItem → ${newItem}`);
		const newLocation = this._delegate.location(newItem);
		logger.debug(`previous(preserveFocus=${preserveFocus}): newLocation → ${newLocation}`);
		if (newLocation) {
			this._view.reveal(newItem, { select: true, focus: true });
			this._open(newLocation, preserveFocus);
		}
	}

	next(preserveFocus: boolean): void {
		if (!this._delegate) {
			logger.debug(`>>> Entering next(preserveFocus=${preserveFocus})`);
			logger.debug(`<<< Exiting next(preserveFocus=${preserveFocus})`);
			return;
		}
		const item = this._anchor();
		logger.debug(`next(preserveFocus=${preserveFocus}): item → ${item}`);
		if (!item) {
			return;
		}
		const newItem = this._delegate.next(item);
		logger.debug(`next(preserveFocus=${preserveFocus}): newItem → ${newItem}`);
		const newLocation = this._delegate.location(newItem);
		logger.debug(`next(preserveFocus=${preserveFocus}): newLocation → ${newLocation}`);
		if (newLocation) {
			this._view.reveal(newItem, { select: true, focus: true });
			this._open(newLocation, preserveFocus);
		}
	}
}
