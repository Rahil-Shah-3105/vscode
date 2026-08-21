import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Model } from '../model';
import { GitBaseExtension, API } from './git-base';
import { Event, EventEmitter } from 'vscode';
import { ApiImpl } from './api1';

export class GitBaseExtensionImpl implements GitBaseExtension {

	enabled: boolean = false;

	private _onDidChangeEnablement = new EventEmitter<boolean>();
	readonly onDidChangeEnablement: Event<boolean> = this._onDidChangeEnablement.event;

	private _model: Model | undefined = undefined;

	set model(model: Model | undefined) {
		logger.debug(`>>> Entering model(model=${model})`);
		this._model = model;

		const enabled = !!model;
		logger.debug(`model(model=${model}): this._model → ${this._model}`);

		if (this.enabled === enabled) {
			return;
		}

		this.enabled = enabled;
		this._onDidChangeEnablement.fire(this.enabled);
		logger.debug(`model(model=${model}): this.enabled → ${this.enabled}`);
	}

	get model(): Model | undefined {
		return this._model;
	}

	constructor(model?: Model) {
		logger.debug(`>>> Entering constructor(model=${model})`);
		if (model) {
			this.enabled = true;
			this._model = model;
			logger.debug(`constructor(model=${model}): this._model → ${this._model}`);
			logger.debug(`constructor(model=${model}): this.enabled → ${this.enabled}`);
		}
	}

	getAPI(version: number): API {
		if (!this._model) {
			logger.debug(`>>> Entering getAPI(version=${version})`);
			logger.debug(`<<< Exiting getAPI(version=${version})`);
			throw new Error('Git model not found');
		}

		if (version !== 1) {
			throw new Error(`No API version ${version} found.`);
		}

		return new ApiImpl(this._model);
	}
}
