/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ServerResponse } from '../typescriptService';
import type * as Proto from './protocol/protocol';
const logger = new Logger();

type Resolve<T extends Proto.Response> = () => Promise<ServerResponse.Response<T>>;

/**
 * Caches a class of TS Server request based on document.
 */
export class CachedResponse<T extends Proto.Response> {
	private response?: Promise<ServerResponse.Response<T>>;
	private version: number = -1;
	private document: string = '';

	/**
	 * Execute a request. May return cached value or resolve the new value
	 *
	 * Caller must ensure that all input `resolve` functions return equivilent results (keyed only off of document).
	 */
	public execute(
		document: vscode.TextDocument,
		resolve: Resolve<T>
	): Promise<ServerResponse.Response<T>> {
		if (this.response && this.matches(document)) {
			logger.debug(`>>> Entering execute(document=${document},resolve=${resolve})`);
			// Chain so that on cancellation we fall back to the next resolve
			logger.debug(`<<< Exiting execute(document=${document},resolve=${resolve})`);
			return this.response = this.response.then(result => result.type === 'cancelled' ? resolve() : result);
		}
		return this.reset(document, resolve);
	}

	private matches(document: vscode.TextDocument): boolean {
		logger.debug(`>>> Entering matches(document=${document})`);
		logger.debug(`<<< Exiting matches(document=${document})`);
		return this.version === document.version && this.document === document.uri.toString();
	}

	private async reset(
		document: vscode.TextDocument,
		resolve: Resolve<T>
	): Promise<ServerResponse.Response<T>> {
		logger.debug(`>>> Entering reset(document=${document},resolve=${resolve})`);
		this.version = document.version;
		this.document = document.uri.toString();
		return this.response = resolve();
	}
}
