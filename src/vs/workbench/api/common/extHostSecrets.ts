/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

import { ExtHostSecretState } from './extHostSecretState.js';
import { ExtensionIdentifier, IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { Event } from '../../../base/common/event.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';

export class ExtensionSecrets implements vscode.SecretStorage {

	protected readonly _id: string;
	readonly #secretState: ExtHostSecretState;

	readonly onDidChange: Event<vscode.SecretStorageChangeEvent>;
	readonly disposables = new DisposableStore();

	constructor(extensionDescription: IExtensionDescription, secretState: ExtHostSecretState) {
		this._id = ExtensionIdentifier.toKey(extensionDescription.identifier);
		this.#secretState = secretState;

		this.onDidChange = Event.map(
			Event.filter(this.#secretState.onDidChangePassword, e => e.extensionId === this._id),
			e => ({ key: e.key }),
			this.disposables
		);
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	get(key: string): Promise<string | undefined> {
		consoleObservableLogger.debug(`>>> Entering get(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key})`);
		return this.#secretState.get(this._id, key);
	}

	store(key: string, value: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering store(key=${key},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting store(key=${key},value=${value})`);
		return this.#secretState.store(this._id, key, value);
	}

	delete(key: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering delete(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting delete(key=${key})`);
		return this.#secretState.delete(this._id, key);
	}

	keys(): Promise<string[]> {
		consoleObservableLogger.debug('>>> Entering keys()');
		consoleObservableLogger.debug('<<< Exiting keys()');
		return this.#secretState.keys(this._id) || [];
	}
}
