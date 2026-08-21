consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtHostContext, MainContext, MainThreadUrlsShape, ExtHostUrlsShape } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { IURLService, IOpenURLOptions } from '../../../platform/url/common/url.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import { IExtensionContributedURLHandler, IExtensionUrlHandler } from '../../services/extensions/browser/extensionUrlHandler.js';
import { ExtensionIdentifier } from '../../../platform/extensions/common/extensions.js';
import { ITrustedDomainService } from '../../contrib/url/browser/trustedDomainService.js';

class ExtensionUrlHandler implements IExtensionContributedURLHandler {

	constructor(
		private readonly proxy: ExtHostUrlsShape,
		private readonly handle: number,
		readonly extensionId: ExtensionIdentifier,
		readonly extensionDisplayName: string
	) { }

	async handleURL(uri: URI, options?: IOpenURLOptions): Promise<boolean> {
		if (!ExtensionIdentifier.equals(this.extensionId, uri.authority)) {
			consoleObservableLogger.debug(`>>> Entering handleURL(uri=${uri},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting handleURL(uri=${uri},options=${options})`);
			return false;
		}

		await this.proxy.$handleExternalUri(this.handle, uri);
		return true;
	}
}

@extHostNamedCustomer(MainContext.MainThreadUrls)
export class MainThreadUrls extends Disposable implements MainThreadUrlsShape {

	private readonly proxy: ExtHostUrlsShape;
	private readonly handlers = new Map<number, { extensionId: ExtensionIdentifier; disposable: IDisposable }>();

	constructor(
		context: IExtHostContext,
		@ITrustedDomainService trustedDomainService: ITrustedDomainService,
		@IURLService private readonly urlService: IURLService,
		@IExtensionUrlHandler private readonly extensionUrlHandler: IExtensionUrlHandler
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},trustedDomainService=${trustedDomainService},urlService=${urlService},extensionUrlHandler=${extensionUrlHandler})`);

		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},trustedDomainService=${trustedDomainService},urlService=${urlService},extensionUrlHandler=${extensionUrlHandler})`);
		this.proxy = context.getProxy(ExtHostContext.ExtHostUrls);
	}

	async $registerUriHandler(handle: number, extensionId: ExtensionIdentifier, extensionDisplayName: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $registerUriHandler(handle=${handle},extensionId=${extensionId},extensionDisplayName=${extensionDisplayName})`);
		const handler = new ExtensionUrlHandler(this.proxy, handle, extensionId, extensionDisplayName);
		consoleObservableLogger.debug(`$registerUriHandler(handle=${handle},extensionId=${extensionId},extensionDisplayName=${extensionDisplayName}): handler → ${handler}`);
		const disposable = this.urlService.registerHandler(handler);
		consoleObservableLogger.debug(`$registerUriHandler(handle=${handle},extensionId=${extensionId},extensionDisplayName=${extensionDisplayName}): disposable → ${disposable}`);

		this.handlers.set(handle, { extensionId, disposable });
		this.extensionUrlHandler.registerExtensionHandler(extensionId, handler);

		consoleObservableLogger.debug(`<<< Exiting $registerUriHandler(handle=${handle},extensionId=${extensionId},extensionDisplayName=${extensionDisplayName})`);
		return undefined;
	}

	async $unregisterUriHandler(handle: number): Promise<void> {
		const tuple = this.handlers.get(handle);
		consoleObservableLogger.debug(`$unregisterUriHandler(handle=${handle}): tuple → ${tuple}`);

		if (!tuple) {
			consoleObservableLogger.debug(`>>> Entering $unregisterUriHandler(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting $unregisterUriHandler(handle=${handle})`);
			return undefined;
		}

		const { extensionId, disposable } = tuple;

		this.extensionUrlHandler.unregisterExtensionHandler(extensionId);
		this.handlers.delete(handle);
		disposable.dispose();

		return undefined;
	}

	async $createAppUri(uri: UriComponents): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering $createAppUri(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting $createAppUri(uri=${uri})`);
		return this.urlService.create(uri);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();

		this.handlers.forEach(({ disposable }) => disposable.dispose());
		this.handlers.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
