consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MainContext, MainThreadLocalizationShape } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IFileService } from '../../../platform/files/common/files.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ILanguagePackService } from '../../../platform/languagePacks/common/languagePacks.js';

@extHostNamedCustomer(MainContext.MainThreadLocalization)
export class MainThreadLocalization extends Disposable implements MainThreadLocalizationShape {

	constructor(
		extHostContext: IExtHostContext,
		@IFileService private readonly fileService: IFileService,
		@ILanguagePackService private readonly languagePackService: ILanguagePackService
	) {
		super();
	}

	async $fetchBuiltInBundleUri(id: string, language: string): Promise<URI | undefined> {
		try {
			const uri = await this.languagePackService.getBuiltInExtensionTranslationsUri(id, language);
			consoleObservableLogger.debug(`$fetchBuiltInBundleUri(id=${id},language=${language}): uri → ${uri}`);
			return uri;
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering $fetchBuiltInBundleUri(id=${id},language=${language})`);
			consoleObservableLogger.debug(`<<< Exiting $fetchBuiltInBundleUri(id=${id},language=${language})`);
			return undefined;
		}
	}

	async $fetchBundleContents(uriComponents: UriComponents): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering $fetchBundleContents(uriComponents=${uriComponents})`);
		const contents = await this.fileService.readFile(URI.revive(uriComponents));
		consoleObservableLogger.debug(`$fetchBundleContents(uriComponents=${uriComponents}): contents → ${contents}`);
		return contents.value.toString();
	}
}
