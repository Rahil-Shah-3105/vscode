consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { IDisposable, combinedDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { createDecorator, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IURLHandler, IURLService, IOpenURLOptions } from '../../../../platform/url/common/url.js';
import { IHostService } from '../../host/browser/host.js';
import { ActivationKind, IExtensionService } from '../common/extensions.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IWorkbenchContribution, WorkbenchPhase, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { IsWebContext } from '../../../../platform/contextkey/common/contextkeys.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { disposableWindowInterval } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { isCancellationError } from '../../../../base/common/errors.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { equalsIgnoreCase } from '../../../../base/common/strings.js';

const FIVE_MINUTES = 5 * 60 * 1000;
const THIRTY_SECONDS = 30 * 1000;
const URL_TO_HANDLE = 'extensionUrlHandler.urlToHandle';
const USER_TRUSTED_EXTENSIONS_CONFIGURATION_KEY = 'extensions.confirmedUriHandlerExtensionIds';
const USER_TRUSTED_EXTENSIONS_STORAGE_KEY = 'extensionUrlHandler.confirmedExtensions';

function isExtensionId(value: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isExtensionId(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isExtensionId(value=${value})`);
	return /^[a-z0-9][a-z0-9\-]*\.[a-z0-9][a-z0-9\-]*$/i.test(value);
}

class UserTrustedExtensionIdStorage {

	get extensions(): string[] {
		const userTrustedExtensionIdsJson = this.storageService.get(USER_TRUSTED_EXTENSIONS_STORAGE_KEY, StorageScope.PROFILE, '[]');

		try {
			return JSON.parse(userTrustedExtensionIdsJson);
		} catch {
			return [];
		}
	}

	constructor(private storageService: IStorageService) { }

	has(id: string): boolean {
		consoleObservableLogger.debug(`>>> Entering has(id=${id})`);
		consoleObservableLogger.debug('<<< Exiting constructor()');
		consoleObservableLogger.debug(`<<< Exiting has(id=${id})`);
		return this.extensions.indexOf(id) > -1;
	}

	add(id: string): void {
		consoleObservableLogger.debug(`>>> Entering add(id=${id})`);
		this.set([...this.extensions, id]);
		consoleObservableLogger.debug(`<<< Exiting add(id=${id})`);
	}

	set(ids: string[]): void {
		consoleObservableLogger.debug(`>>> Entering set(ids=${ids})`);
		this.storageService.store(USER_TRUSTED_EXTENSIONS_STORAGE_KEY, JSON.stringify(ids), StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting set(ids=${ids})`);
	}
}

export const IExtensionUrlHandler = createDecorator<IExtensionUrlHandler>('extensionUrlHandler');

export interface IExtensionContributedURLHandler extends IURLHandler {
	extensionDisplayName: string;
}

export interface IExtensionUrlHandler {
	readonly _serviceBrand: undefined;
	registerExtensionHandler(extensionId: ExtensionIdentifier, handler: IExtensionContributedURLHandler): void;
	unregisterExtensionHandler(extensionId: ExtensionIdentifier): void;
}

export interface IExtensionUrlHandlerOverride {
	canHandleURL(uri: URI): boolean;
	handleURL(uri: URI): Promise<boolean>;
}

export class ExtensionUrlHandlerOverrideRegistry {

	private static readonly handlers = new Set<IExtensionUrlHandlerOverride>();

	static registerHandler(handler: IExtensionUrlHandlerOverride): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerHandler(handler=${handler})`);
		this.handlers.add(handler);

		consoleObservableLogger.debug(`<<< Exiting registerHandler(handler=${handler})`);
		return toDisposable(() => this.handlers.delete(handler));
	}

	static getHandler(uri: URI): IExtensionUrlHandlerOverride | undefined {
		for (const handler of this.handlers) {
			consoleObservableLogger.debug(`>>> Entering getHandler(uri=${uri})`);
			if (handler.canHandleURL(uri)) {
				return handler;
			consoleObservableLogger.debug(`<<< Exiting getHandler(uri=${uri})`);
			}
		}

		return undefined;
	}
}

/**
 * This class handles URLs which are directed towards extensions.
 * If a URL is directed towards an inactive extension, it buffers it,
 * activates the extension and re-opens the URL once the extension registers
 * a URL handler. If the extension never registers a URL handler, the urls
 * will eventually be garbage collected.
 *
 * It also makes sure the user confirms opening URLs directed towards extensions.
 */
class ExtensionUrlHandler implements IExtensionUrlHandler, IURLHandler {

	readonly _serviceBrand: undefined;

	private extensionHandlers = new Map<string, IExtensionContributedURLHandler>();
	private uriBuffer = new Map<string, { timestamp: number; uri: URI }[]>();
	private userTrustedExtensionsStorage: UserTrustedExtensionIdStorage;
	private disposable: IDisposable;

	constructor(
		@IURLService urlService: IURLService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IDialogService private readonly dialogService: IDialogService,
		@ICommandService private readonly commandService: ICommandService,
		@IHostService private readonly hostService: IHostService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@INotificationService private readonly notificationService: INotificationService,
		@IProductService private readonly productService: IProductService,
	) {
		this.userTrustedExtensionsStorage = new UserTrustedExtensionIdStorage(storageService);

		const interval = disposableWindowInterval(mainWindow, () => this.garbageCollect(), THIRTY_SECONDS);
		const urlToHandleValue = this.storageService.get(URL_TO_HANDLE, StorageScope.WORKSPACE);
		if (urlToHandleValue) {
			this.storageService.remove(URL_TO_HANDLE, StorageScope.WORKSPACE);
			this.handleURL(URI.revive(JSON.parse(urlToHandleValue)), { trusted: true });
		}

		const cache = ExtensionUrlBootstrapHandler.cache;
		const drainTimeout = setTimeout(() => cache.forEach(([uri, option]) => this.handleURL(uri, option)));

		this.disposable = combinedDisposable(
			urlService.registerHandler(this),
			interval,
			toDisposable(() => clearTimeout(drainTimeout))
		);
	}

	async handleURL(uri: URI, options?: IOpenURLOptions): Promise<boolean> {
		if (!isExtensionId(uri.authority)) {
			consoleObservableLogger.debug(`>>> Entering handleURL(uri=${uri},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting handleURL(uri=${uri},options=${options})`);
			return false;
		}

		const overrideHandler = ExtensionUrlHandlerOverrideRegistry.getHandler(uri);
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): overrideHandler → ${overrideHandler}`);
		const extensionId = uri.authority;

		const initialHandler = this.extensionHandlers.get(ExtensionIdentifier.toKey(extensionId));
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): initialHandler → ${initialHandler}`);
		let extensionDisplayName: string;
		let extensionInstalled = !!initialHandler;
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): extensionInstalled → ${extensionInstalled}`);

		if (!initialHandler) {
			// The extension is not yet activated, so let's check if it is installed and enabled
			const extension = await this.extensionService.getExtension(extensionId);
			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): extension → ${extension}`);
			extensionInstalled = !!extension;
			if (!extension && !overrideHandler) {
				await this.handleUnhandledURL(uri, extensionId, options);
				return true;
			}
			extensionDisplayName = extension?.displayName ?? extensionId;
		} else {
			extensionDisplayName = initialHandler.extensionDisplayName;
			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): extensionDisplayName → ${extensionDisplayName}`);
		}

		const trusted = options?.trusted
			|| this.productService.trustedExtensionProtocolHandlers?.some(value => equalsIgnoreCase(value, extensionId))
			|| this.didUserTrustExtension(ExtensionIdentifier.toKey(extensionId));

		if (!trusted) {
			const uriString = uri.toString(false);
			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): uriString → ${uriString}`);
			let uriLabel = uriString;
			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): uriLabel → ${uriLabel}`);

			if (uriLabel.length > 40) {
				uriLabel = `${uriLabel.substring(0, 30)}...${uriLabel.substring(uriLabel.length - 5)}`;
			}

			const result = await this.dialogService.confirm({
				message: localize('confirmUrl', "Allow '{0}' extension to open this URI?", extensionDisplayName),
				checkbox: {
					label: localize('rememberConfirmUrl', "Do not ask me again for this extension"),
				},
				primaryButton: localize({ key: 'open', comment: ['&& denotes a mnemonic'] }, "&&Open"),
				custom: {
					markdownDetails: [{
						markdown: new MarkdownString(`<div title="${uriString}" aria-label='${uriString}'>${uriLabel}</div>`, { supportHtml: true }),
					}]
				}
			});

			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): result → ${result}`);
			if (!result.confirmed) {
				return true;
			}

			if (result.checkboxChecked) {
				this.userTrustedExtensionsStorage.add(ExtensionIdentifier.toKey(extensionId));
			}
		}

		if (overrideHandler) {
			const handled = await overrideHandler.handleURL(uri);
			consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): handled → ${handled}`);
			if (handled) {
				return handled;
			}
		}

		if (!extensionInstalled) {
			await this.handleUnhandledURL(uri, extensionId, { ...options, trusted: true });
			return true;
		}

		const handler = this.extensionHandlers.get(ExtensionIdentifier.toKey(extensionId));
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): handler → ${handler}`);

		if (handler) {
			if (!initialHandler) {
				// forward it directly
				return await this.handleURLByExtension(extensionId, handler, uri, options);
			}

			// let the ExtensionUrlHandler instance handle this
			return false;
		}

		// collect URI for eventual extension activation
		const timestamp = new Date().getTime();
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): timestamp → ${timestamp}`);
		let uris = this.uriBuffer.get(ExtensionIdentifier.toKey(extensionId));
		consoleObservableLogger.debug(`handleURL(uri=${uri},options=${options}): uris → ${uris}`);

		if (!uris) {
			uris = [];
			this.uriBuffer.set(ExtensionIdentifier.toKey(extensionId), uris);
		}

		uris.push({ timestamp, uri });

		// activate the extension using ActivationKind.Immediate because URI handling might be part
		// of resolving authorities (via authentication extensions)
		await this.extensionService.activateByEvent(`onUri:${ExtensionIdentifier.toKey(extensionId)}`, ActivationKind.Immediate);
		return true;
	}

	registerExtensionHandler(extensionId: ExtensionIdentifier, handler: IExtensionContributedURLHandler): void {
		this.extensionHandlers.set(ExtensionIdentifier.toKey(extensionId), handler);

		const uris = this.uriBuffer.get(ExtensionIdentifier.toKey(extensionId)) || [];
		consoleObservableLogger.debug(`registerExtensionHandler(extensionId=${extensionId},handler=${handler}): uris → ${uris}`);

		for (const { uri } of uris) {
			consoleObservableLogger.debug(`>>> Entering registerExtensionHandler(extensionId=${extensionId},handler=${handler})`);
			consoleObservableLogger.debug(`<<< Exiting registerExtensionHandler(extensionId=${extensionId},handler=${handler})`);
			this.handleURLByExtension(extensionId, handler, uri);
		}

		this.uriBuffer.delete(ExtensionIdentifier.toKey(extensionId));
	}

	unregisterExtensionHandler(extensionId: ExtensionIdentifier): void {
		consoleObservableLogger.debug(`>>> Entering unregisterExtensionHandler(extensionId=${extensionId})`);
		this.extensionHandlers.delete(ExtensionIdentifier.toKey(extensionId));
		consoleObservableLogger.debug(`<<< Exiting unregisterExtensionHandler(extensionId=${extensionId})`);
	}

	private async handleURLByExtension(extensionId: ExtensionIdentifier | string, handler: IURLHandler, uri: URI, options?: IOpenURLOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering handleURLByExtension(extensionId=${extensionId},handler=${handler},uri=${uri},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting handleURLByExtension(extensionId=${extensionId},handler=${handler},uri=${uri},options=${options})`);
		return await handler.handleURL(uri, options);
	}

	private async handleUnhandledURL(uri: URI, extensionId: string, options?: IOpenURLOptions): Promise<void> {
		try {
			await this.commandService.executeCommand('workbench.extensions.installExtension', extensionId, {
				justification: {
					reason: `${localize('installDetail', "This extension wants to open a URI:")}\n${uri.toString()}`,
					action: localize('openUri', "Open URI")
				},
				enable: true,
				installPreReleaseVersion: this.productService.quality !== 'stable'
			});
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering handleUnhandledURL(uri=${uri},extensionId=${extensionId},options=${options})`);
			if (!isCancellationError(error)) {
				consoleObservableLogger.error(`Exception in handleUnhandledURL(uri=${uri},extensionId=${extensionId},options=${options}): ${(error as Error).message}`, error);
				this.notificationService.error(error);
			}
			consoleObservableLogger.debug(`<<< Exiting handleUnhandledURL(uri=${uri},extensionId=${extensionId},options=${options})`);
			return;
		}

		const extension = await this.extensionService.getExtension(extensionId);
		consoleObservableLogger.debug(`handleUnhandledURL(uri=${uri},extensionId=${extensionId},options=${options}): extension → ${extension}`);

		if (extension) {
			await this.handleURL(uri, { ...options, trusted: true });
		}

		/* Extension cannot be added and require window reload */
		else {
			const result = await this.dialogService.confirm({
				message: localize('reloadAndHandle', "Extension '{0}' is not loaded. Would you like to reload the window to load the extension and open the URL?", extensionId),
				primaryButton: localize({ key: 'reloadAndOpen', comment: ['&& denotes a mnemonic'] }, "&&Reload Window and Open")
			});

			consoleObservableLogger.debug(`handleUnhandledURL(uri=${uri},extensionId=${extensionId},options=${options}): result → ${result}`);
			if (!result.confirmed) {
				return;
			}

			this.storageService.store(URL_TO_HANDLE, JSON.stringify(uri.toJSON()), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			await this.hostService.reload();
		}
	}

	// forget about all uris buffered more than 5 minutes ago
	private garbageCollect(): void {
		const now = new Date().getTime();
		consoleObservableLogger.debug(`garbageCollect(): now → ${now}`);
		const uriBuffer = new Map<string, { timestamp: number; uri: URI }[]>();
		consoleObservableLogger.debug(`garbageCollect(): uriBuffer → ${uriBuffer}`);

		this.uriBuffer.forEach((uris, extensionId) => {
			consoleObservableLogger.debug('>>> Entering garbageCollect()');
			uris = uris.filter(({ timestamp }) => now - timestamp < FIVE_MINUTES);

			if (uris.length > 0) {
				uriBuffer.set(extensionId, uris);
			}
		});

		this.uriBuffer = uriBuffer;
		consoleObservableLogger.debug(`garbageCollect(): this.uriBuffer → ${this.uriBuffer}`);
	}

	private didUserTrustExtension(id: string): boolean {
		if (this.userTrustedExtensionsStorage.has(id)) {
			consoleObservableLogger.debug(`>>> Entering didUserTrustExtension(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting didUserTrustExtension(id=${id})`);
			return true;
		}

		return this.getConfirmedTrustedExtensionIdsFromConfiguration().indexOf(id) > -1;
	}

	private getConfirmedTrustedExtensionIdsFromConfiguration(): Array<string> {
		const trustedExtensionIds = this.configurationService.getValue(USER_TRUSTED_EXTENSIONS_CONFIGURATION_KEY);
		consoleObservableLogger.debug(`getConfirmedTrustedExtensionIdsFromConfiguration(): trustedExtensionIds → ${trustedExtensionIds}`);

		if (!Array.isArray(trustedExtensionIds)) {
			consoleObservableLogger.debug('>>> Entering getConfirmedTrustedExtensionIdsFromConfiguration()');
		consoleObservableLogger.debug('<<< Exiting getConfirmedTrustedExtensionIdsFromConfiguration()');
			return [];
		}

		return trustedExtensionIds;
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposable.dispose();
		this.extensionHandlers.clear();
		this.uriBuffer.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

registerSingleton(IExtensionUrlHandler, ExtensionUrlHandler, InstantiationType.Eager);

/**
 * This class handles URLs before `ExtensionUrlHandler` is instantiated.
 * More info: https://github.com/microsoft/vscode/issues/73101
 */
class ExtensionUrlBootstrapHandler implements IWorkbenchContribution, IURLHandler {

	static readonly ID = 'workbench.contrib.extensionUrlBootstrapHandler';

	private static _cache: [URI, IOpenURLOptions | undefined][] = [];
	private static disposable: IDisposable;

	static get cache(): [URI, IOpenURLOptions | undefined][] {
		ExtensionUrlBootstrapHandler.disposable.dispose();

		const result = ExtensionUrlBootstrapHandler._cache;
		ExtensionUrlBootstrapHandler._cache = [];
		return result;
	}

	constructor(@IURLService urlService: IURLService) {
		ExtensionUrlBootstrapHandler.disposable = urlService.registerHandler(this);
		consoleObservableLogger.debug('>>> Entering constructor()');
	}

	async handleURL(uri: URI, options?: IOpenURLOptions): Promise<boolean> {
		if (!isExtensionId(uri.authority)) {
			return false;
		}

		ExtensionUrlBootstrapHandler._cache.push([uri, options]);
		return true;
	}
}

registerWorkbenchContribution2(ExtensionUrlBootstrapHandler.ID, ExtensionUrlBootstrapHandler, WorkbenchPhase.BlockRestore /* registration only */);

class ManageAuthorizedExtensionURIsAction extends Action2 {

	constructor() {
		super({
			id: 'workbench.extensions.action.manageAuthorizedExtensionURIs',
			title: localize2('manage', 'Manage Authorized Extension URIs...'),
			category: localize2('extensions', 'Extensions'),
			menu: {
				id: MenuId.CommandPalette,
				when: IsWebContext.toNegated()
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const storageService = accessor.get(IStorageService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): storageService → ${storageService}`);
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): quickInputService → ${quickInputService}`);
		const storage = new UserTrustedExtensionIdStorage(storageService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): storage → ${storage}`);
		const items = storage.extensions.map((label): IQuickPickItem => ({ label, picked: true }));
		consoleObservableLogger.debug(`run(accessor=${accessor}): items → ${items}`);

		if (items.length === 0) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			await quickInputService.pick([{ label: localize('no', 'There are currently no authorized extension URIs.') }]);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}

		const result = await quickInputService.pick(items, { canPickMany: true });
		consoleObservableLogger.debug(`run(accessor=${accessor}): result → ${result}`);

		if (!result) {
			return;
		}

		storage.set(result.map(item => item.label));
	}
}

registerAction2(ManageAuthorizedExtensionURIsAction);
