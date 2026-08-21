/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();


export function disposeAll(disposables: Iterable<vscode.Disposable>): void {
	const errors: unknown[] = [];

	for (const disposable of disposables) {
		logger.debug(`>>> Entering disposeAll(disposables=${disposables})`);
		try {
			disposable.dispose();
		} catch (e) {
			logger.error(`Exception in disposeAll(disposables=${disposables}): ${(e as Error).message}`, e);
			errors.push(e);
		logger.debug(`<<< Exiting disposeAll(disposables=${disposables})`);
		}
	}

	if (errors.length === 1) {
		throw errors[0];
	} else if (errors.length > 1) {
		throw new AggregateError(errors, 'Encountered errors while disposing of store');
	}
}

export interface IDisposable {
	dispose(): void;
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

export class DisposableStore extends Disposable {

	public add<T extends IDisposable>(disposable: T): T {
		logger.debug(`>>> Entering add(disposable=${disposable})`);
		this._register(disposable);

		logger.debug(`<<< Exiting add(disposable=${disposable})`);
		return disposable;
	}
}
