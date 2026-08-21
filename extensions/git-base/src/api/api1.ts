import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, commands } from 'vscode';
import { Model } from '../model';
import { getRemoteSourceActions, pickRemoteSource } from '../remoteSource';
import { GitBaseExtensionImpl } from './extension';
import { API, PickRemoteSourceOptions, PickRemoteSourceResult, RemoteSourceAction, RemoteSourceProvider } from './git-base';

export class ApiImpl implements API {

	constructor(private _model: Model) { }

	pickRemoteSource(options: PickRemoteSourceOptions): Promise<PickRemoteSourceResult | string | undefined> {
		logger.debug(`>>> Entering pickRemoteSource(options=${options})`);
		logger.debug(`<<< Exiting pickRemoteSource(options=${options})`);
		return pickRemoteSource(this._model, options);
	}

	getRemoteSourceActions(url: string): Promise<RemoteSourceAction[]> {
		logger.debug(`>>> Entering getRemoteSourceActions(url=${url})`);
		logger.debug(`<<< Exiting getRemoteSourceActions(url=${url})`);
		return getRemoteSourceActions(this._model, url);
	}

	registerRemoteSourceProvider(provider: RemoteSourceProvider): Disposable {
		logger.debug(`>>> Entering registerRemoteSourceProvider(provider=${provider})`);
		logger.debug(`<<< Exiting registerRemoteSourceProvider(provider=${provider})`);
		return this._model.registerRemoteSourceProvider(provider);
	}
}

export function registerAPICommands(extension: GitBaseExtensionImpl): Disposable {
	const disposables: Disposable[] = [];

	disposables.push(commands.registerCommand('git-base.api.getRemoteSources', (opts?: PickRemoteSourceOptions) => {
		logger.debug(`>>> Entering registerAPICommands(extension=${extension})`);
		if (!extension.model || !opts) {
		logger.debug(`<<< Exiting registerAPICommands(extension=${extension})`);
			return;
		}

		return pickRemoteSource(extension.model, opts);
	}));

	return Disposable.from(...disposables);
}
