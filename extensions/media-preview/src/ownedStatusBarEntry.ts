/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { Disposable } from './util/dispose';

export abstract class PreviewStatusBarEntry extends Disposable {
	private _showOwner: unknown | undefined;

	protected readonly entry: vscode.StatusBarItem;

	constructor(id: string, name: string, alignment: vscode.StatusBarAlignment, priority: number) {
		super();
		logger.debug(`>>> Entering constructor(id=${id},name=${name},alignment=${alignment},priority=${priority})`);
		this.entry = this._register(vscode.window.createStatusBarItem(id, alignment, priority));
		this.entry.name = name;
	}

	protected showItem(owner: unknown, text: string) {
		logger.debug(`>>> Entering showItem(owner=${owner},text=${text})`);
		this._showOwner = owner;
		this.entry.text = text;
		this.entry.show();
		logger.debug(`showItem(owner=${owner},text=${text}): this._showOwner → ${this._showOwner}`);
	}

	public hide(owner: unknown) {
		logger.debug(`>>> Entering hide(owner=${owner})`);
		if (owner === this._showOwner) {
			this.entry.hide();
			this._showOwner = undefined;
			logger.debug(`hide(owner=${owner}): this._showOwner → ${this._showOwner}`);
		}
	}
}
