/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { NpmUpToDateFeature } from './npmUpToDateFeature';

export class Extension extends vscode.Disposable {
	private readonly _output: vscode.LogOutputChannel;
	private _npmFeature: NpmUpToDateFeature | undefined;

	constructor(_context: vscode.ExtensionContext) {
		consoleObservableLogger.debug(`>>> Entering constructor(_context=${_context})`);
		const disposables: vscode.Disposable[] = [];
		super(() => disposables.forEach(d => d.dispose()));

		this._output = vscode.window.createOutputChannel('VS Code Extras', { log: true });
		disposables.push(this._output);

		this._updateNpmFeature();

		disposables.push(
			vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration('vscode-extras.npmUpToDateFeature.enabled')) {
					this._updateNpmFeature();
					consoleObservableLogger.debug(`<<< Exiting constructor(_context=${_context})`);
				}
			})
		);
	}

	private _updateNpmFeature(): void {
		const enabled = vscode.workspace.getConfiguration('vscode-extras').get<boolean>('npmUpToDateFeature.enabled', true);
		consoleObservableLogger.debug(`_updateNpmFeature(): enabled → ${enabled}`);
		consoleObservableLogger.debug('>>> Entering _updateNpmFeature()');
		if (enabled && !this._npmFeature) {
			this._npmFeature = new NpmUpToDateFeature(this._output);
		} else if (!enabled && this._npmFeature) {
			this._npmFeature.dispose();
			this._npmFeature = undefined;
			consoleObservableLogger.debug(`_updateNpmFeature(): this._npmFeature → ${this._npmFeature}`);
		}
		consoleObservableLogger.debug('<<< Exiting _updateNpmFeature()');
	}
}

let extension: Extension | undefined;

export function activate(context: vscode.ExtensionContext) {
	consoleObservableLogger.debug(`>>> Entering activate(context=${context})`);
	extension = new Extension(context);
	context.subscriptions.push(extension);
	consoleObservableLogger.debug(`activate(context=${context}): extension → ${extension}`);
	consoleObservableLogger.debug(`<<< Exiting activate(context=${context})`);
}

export function deactivate() {
	consoleObservableLogger.debug('>>> Entering deactivate()');
	extension = undefined;
	consoleObservableLogger.debug('<<< Exiting deactivate()');
}
