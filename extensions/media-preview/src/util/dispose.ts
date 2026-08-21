/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";

export function disposeAll(disposables: vscode.Disposable[]): void {
	while (disposables.length) {
		logger.debug(`>>> Entering disposeAll(disposables=${disposables})`);
		const item = disposables.pop();
		if (item) {
			logger.debug(`disposeAll(disposables=${disposables}): item → ${item}`);
			item.dispose();
			logger.debug(`<<< Exiting disposeAll(disposables=${disposables})`);
		}
	}
}

export abstract class Disposable {
	private _isDisposed = false;

	protected _disposables: vscode.Disposable[] = [];

	public dispose(): void {
		if (this._isDisposed) {
			logger.debug('>>> Entering dispose()');
			return;
		}
		this._isDisposed = true;
		disposeAll(this._disposables);
		logger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
	}

	protected _register<T extends vscode.Disposable>(value: T): T {
		if (this._isDisposed) {
			logger.debug(`>>> Entering _register(value=${value})`);
			logger.debug(`<<< Exiting _register(value=${value})`);
			value.dispose();
		} else {
			this._disposables.push(value);
		}
		return value;
	}

	protected get isDisposed() {
		logger.debug('>>> Entering isDisposed()');
		logger.debug('<<< Exiting isDisposed()');
		return this._isDisposed;
	}
}
