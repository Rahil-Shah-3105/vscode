/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Model } from '../model';
import type { GitExtension, Repository, API } from './git';
import logger from "../utils/logger.js";
import { ApiRepository, ApiImpl } from './api1';
import { Event, EventEmitter } from 'vscode';
import { CloneManager } from '../cloneManager';

function deprecated(_target: unknown, key: string | symbol, descriptor: PropertyDescriptor): void {
	if (typeof descriptor.value !== 'function') {
		logger.debug(`>>> Entering deprecated(_target=${_target},key=${key},descriptor=${descriptor})`);
		logger.debug(`<<< Exiting deprecated(_target=${_target},key=${key},descriptor=${descriptor})`);
		throw new Error('not supported');
	}

	const original = descriptor.value;
	descriptor.value = function (this: unknown, ...args: unknown[]) {
		logger.debug(`>>> Entering function(this=${this},args=${args})`);
		console.warn(`Git extension API method '${String(key)}' is deprecated.`);
		return original.apply(this, args);
	};
}

export class GitExtensionImpl implements GitExtension {

	enabled: boolean = false;

	private _onDidChangeEnablement = new EventEmitter<boolean>();
	readonly onDidChangeEnablement: Event<boolean> = this._onDidChangeEnablement.event;

	private _model: Model | undefined = undefined;
	private _cloneManager: CloneManager | undefined = undefined;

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
		logger.info(`model(model=${model}): enabled → ${enabled}`);
	}

	get model(): Model | undefined {
		return this._model;
	}

	set cloneManager(cloneManager: CloneManager | undefined) {
		logger.debug(`>>> Entering cloneManager(cloneManager=${cloneManager})`);
		this._cloneManager = cloneManager;
		logger.debug(`cloneManager(cloneManager=${cloneManager}): this._cloneManager → ${this._cloneManager}`);
	}

	constructor(privates?: { model: Model; cloneManager: CloneManager }) {
		logger.debug(`>>> Entering constructor(privates=${privates})`);
		if (privates) {
			this.enabled = true;
			this._model = privates.model;
			logger.debug(`constructor(privates=${privates}): this.enabled → ${this.enabled}`);
			logger.debug(`constructor(privates=${privates}): this._model → ${this._model}`);
			this._cloneManager = privates.cloneManager;
		}
	}

	@deprecated
	async getGitPath(): Promise<string> {
		if (!this._model) {
			logger.debug('>>> Entering getGitPath()');
		logger.debug('<<< Exiting getGitPath()');
			throw new Error('Git model not found');
		}

		return this._model.git.path;
	}

	@deprecated
	async getRepositories(): Promise<Repository[]> {
		if (!this._model) {
			logger.debug('>>> Entering getRepositories()');
		logger.debug('<<< Exiting getRepositories()');
			throw new Error('Git model not found');
		}

		return this._model.repositories.map(repository => new ApiRepository(repository));
	}

	getAPI(version: number): API {
		if (!this._model || !this._cloneManager) {
			logger.debug(`>>> Entering getAPI(version=${version})`);
			logger.debug(`<<< Exiting getAPI(version=${version})`);
			throw new Error('Git model not found');
		}

		if (version !== 1) {
			throw new Error(`No API version ${version} found.`);
		}

		return new ApiImpl({ model: this._model, cloneManager: this._cloneManager });
	}
}
