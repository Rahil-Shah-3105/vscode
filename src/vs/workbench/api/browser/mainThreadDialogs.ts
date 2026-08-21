consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';
import { MainThreadDiaglogsShape, MainContext, MainThreadDialogOpenOptions, MainThreadDialogSaveOptions } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { IFileDialogService, IOpenDialogOptions, ISaveDialogOptions } from '../../../platform/dialogs/common/dialogs.js';

@extHostNamedCustomer(MainContext.MainThreadDialogs)
export class MainThreadDialogs implements MainThreadDiaglogsShape {

	constructor(
		context: IExtHostContext,
		@IFileDialogService private readonly _fileDialogService: IFileDialogService,
	) {
		//
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		//
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	async $showOpenDialog(options?: MainThreadDialogOpenOptions): Promise<URI[] | undefined> {
		const convertedOptions = MainThreadDialogs._convertOpenOptions(options);
		consoleObservableLogger.debug(`$showOpenDialog(options=${options}): convertedOptions → ${convertedOptions}`);
		if (!convertedOptions.defaultUri) {
			consoleObservableLogger.debug(`>>> Entering $showOpenDialog(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting $showOpenDialog(options=${options})`);
			convertedOptions.defaultUri = await this._fileDialogService.defaultFilePath();
		}
		return Promise.resolve(this._fileDialogService.showOpenDialog(convertedOptions));
	}

	async $showSaveDialog(options?: MainThreadDialogSaveOptions): Promise<URI | undefined> {
		const convertedOptions = MainThreadDialogs._convertSaveOptions(options);
		consoleObservableLogger.debug(`$showSaveDialog(options=${options}): convertedOptions → ${convertedOptions}`);
		if (!convertedOptions.defaultUri) {
			consoleObservableLogger.debug(`>>> Entering $showSaveDialog(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting $showSaveDialog(options=${options})`);
			convertedOptions.defaultUri = await this._fileDialogService.defaultFilePath();
		}
		return Promise.resolve(this._fileDialogService.showSaveDialog(convertedOptions));
	}

	private static _convertOpenOptions(options?: MainThreadDialogOpenOptions): IOpenDialogOptions {
		const result: IOpenDialogOptions = {
			openLabel: options?.openLabel || undefined,
			canSelectFiles: options?.canSelectFiles || (!options?.canSelectFiles && !options?.canSelectFolders),
			canSelectFolders: options?.canSelectFolders,
			canSelectMany: options?.canSelectMany,
			defaultUri: options?.defaultUri ? URI.revive(options.defaultUri) : undefined,
			title: options?.title || undefined,
			availableFileSystems: []
		};
		if (options?.filters) {
			consoleObservableLogger.debug(`>>> Entering _convertOpenOptions(options=${options})`);
			result.filters = [];
			for (const [key, value] of Object.entries(options.filters)) {
				consoleObservableLogger.debug(`_convertOpenOptions(options=${options}): result.filters → ${result.filters}`);
				result.filters.push({ name: key, extensions: value });
			consoleObservableLogger.debug(`<<< Exiting _convertOpenOptions(options=${options})`);
			}
		}
		return result;
	}

	private static _convertSaveOptions(options?: MainThreadDialogSaveOptions): ISaveDialogOptions {
		const result: ISaveDialogOptions = {
			defaultUri: options?.defaultUri ? URI.revive(options.defaultUri) : undefined,
			saveLabel: options?.saveLabel || undefined,
			title: options?.title || undefined
		};
		if (options?.filters) {
			consoleObservableLogger.debug(`>>> Entering _convertSaveOptions(options=${options})`);
			result.filters = [];
			for (const [key, value] of Object.entries(options.filters)) {
				consoleObservableLogger.debug(`_convertSaveOptions(options=${options}): result.filters → ${result.filters}`);
				result.filters.push({ name: key, extensions: value });
			consoleObservableLogger.debug(`<<< Exiting _convertSaveOptions(options=${options})`);
			}
		}
		return result;
	}
}
