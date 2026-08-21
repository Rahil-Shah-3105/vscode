consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { cloneAndChange } from '../../../base/common/objects.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { DefaultURITransformer, IURITransformer, transformAndReviveIncomingURIs } from '../../../base/common/uriIpc.js';
import { IChannel, IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import {
	IExtensionIdentifier, IExtensionTipsService, IGalleryExtension, ILocalExtension, IExtensionsControlManifest, InstallOptions,
	UninstallOptions, Metadata, IExtensionManagementService, DidUninstallExtensionEvent, InstallExtensionEvent, InstallExtensionResult,
	UninstallExtensionEvent, InstallOperation, InstallExtensionInfo, IProductVersion, DidUpdateExtensionMetadata, UninstallExtensionInfo,
	IAllowedExtensionsService
} from './extensionManagement.js';
import { ExtensionType, IExtensionManifest, TargetPlatform } from '../../extensions/common/extensions.js';
import { IProductService } from '../../product/common/productService.js';
import { CommontExtensionManagementService } from './abstractExtensionManagementService.js';
import { language } from '../../../base/common/platform.js';
import { RemoteAgentConnectionContext } from '../../remote/common/remoteAgentEnvironment.js';

function transformIncomingURI(uri: UriComponents, transformer: IURITransformer | null): URI;
function transformIncomingURI(uri: UriComponents | undefined, transformer: IURITransformer | null): URI | undefined;
function transformIncomingURI(uri: UriComponents | undefined, transformer: IURITransformer | null): URI | undefined {
	consoleObservableLogger.debug(`>>> Entering transformIncomingURI(uri=${uri},transformer=${transformer})`);
	consoleObservableLogger.debug(`<<< Exiting transformIncomingURI(uri=${uri},transformer=${transformer})`);
	return uri ? URI.revive(transformer ? transformer.transformIncoming(uri) : uri) : undefined;
}

function transformOutgoingURI(uri: URI, transformer: IURITransformer | null): URI {
	consoleObservableLogger.debug(`>>> Entering transformOutgoingURI(uri=${uri},transformer=${transformer})`);
	consoleObservableLogger.debug(`<<< Exiting transformOutgoingURI(uri=${uri},transformer=${transformer})`);
	return transformer ? transformer.transformOutgoingURI(uri) : uri;
}

function transformIncomingExtension(extension: ILocalExtension, transformer: IURITransformer | null): ILocalExtension {
	consoleObservableLogger.debug(`>>> Entering transformIncomingExtension(extension=${extension},transformer=${transformer})`);
	transformer = transformer ? transformer : DefaultURITransformer;
	const manifest = extension.manifest;
	const transformed = transformAndReviveIncomingURIs({ ...extension, ...{ manifest: undefined } }, transformer);
	consoleObservableLogger.debug(`transformIncomingExtension(extension=${extension},transformer=${transformer}): transformed → ${transformed}`);
	return { ...transformed, ...{ manifest } };
}

function transformIncomingOptions<O extends { profileLocation?: UriComponents }>(options: O | undefined, transformer: IURITransformer | null): O | undefined {
	return options?.profileLocation ? transformAndReviveIncomingURIs(options, transformer ?? DefaultURITransformer) : options;
}

function transformOutgoingExtension(extension: ILocalExtension, transformer: IURITransformer | null): ILocalExtension {
	consoleObservableLogger.debug(`>>> Entering transformOutgoingExtension(extension=${extension},transformer=${transformer})`);
	consoleObservableLogger.debug(`<<< Exiting transformOutgoingExtension(extension=${extension},transformer=${transformer})`);
	return transformer ? cloneAndChange(extension, value => value instanceof URI ? transformer.transformOutgoingURI(value) : undefined) : extension;
}

export class ExtensionManagementChannel<TContext = RemoteAgentConnectionContext | string> implements IServerChannel<TContext> {

	readonly onInstallExtension: Event<InstallExtensionEvent>;
	readonly onDidInstallExtensions: Event<readonly InstallExtensionResult[]>;
	readonly onUninstallExtension: Event<UninstallExtensionEvent>;
	readonly onDidUninstallExtension: Event<DidUninstallExtensionEvent>;
	readonly onDidUpdateExtensionMetadata: Event<DidUpdateExtensionMetadata>;

	constructor(private service: IExtensionManagementService, private getUriTransformer: (requestContext: TContext) => IURITransformer | null) {
		this.onInstallExtension = Event.buffer(service.onInstallExtension, 'onInstallExtension', true);
		this.onDidInstallExtensions = Event.buffer(service.onDidInstallExtensions, 'onDidInstallExtensions', true);
		this.onUninstallExtension = Event.buffer(service.onUninstallExtension, 'onUninstallExtension', true);
		this.onDidUninstallExtension = Event.buffer(service.onDidUninstallExtension, 'onDidUninstallExtension', true);
		this.onDidUpdateExtensionMetadata = Event.buffer(service.onDidUpdateExtensionMetadata, 'onDidUpdateExtensionMetadata', true);
		consoleObservableLogger.debug(`<<< Exiting constructor(IExtensionTipsService=${IExtensionTipsService})`);
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	listen(context: any, event: string): Event<any> {
		const uriTransformer = this.getUriTransformer(context);
		switch (event) {
			case 'onInstallExtension': {
				return Event.map<InstallExtensionEvent, InstallExtensionEvent>(this.onInstallExtension, e => {
					return {
						...e,
						profileLocation: e.profileLocation ? transformOutgoingURI(e.profileLocation, uriTransformer) : e.profileLocation
					};
				});
			}
			case 'onDidInstallExtensions': {
				return Event.map<readonly InstallExtensionResult[], readonly InstallExtensionResult[]>(this.onDidInstallExtensions, results =>
					results.map(i => ({
						...i,
						local: i.local ? transformOutgoingExtension(i.local, uriTransformer) : i.local,
						profileLocation: i.profileLocation ? transformOutgoingURI(i.profileLocation, uriTransformer) : i.profileLocation
					})));
			}
			case 'onUninstallExtension': {
				return Event.map<UninstallExtensionEvent, UninstallExtensionEvent>(this.onUninstallExtension, e => {
					return {
						...e,
						profileLocation: e.profileLocation ? transformOutgoingURI(e.profileLocation, uriTransformer) : e.profileLocation
					};
				});
			}
			case 'onDidUninstallExtension': {
				return Event.map<DidUninstallExtensionEvent, DidUninstallExtensionEvent>(this.onDidUninstallExtension, e => {
					return {
						...e,
						profileLocation: e.profileLocation ? transformOutgoingURI(e.profileLocation, uriTransformer) : e.profileLocation
					};
				});
			}
			case 'onDidUpdateExtensionMetadata': {
				return Event.map<DidUpdateExtensionMetadata, DidUpdateExtensionMetadata>(this.onDidUpdateExtensionMetadata, e => {
					return {
						local: transformOutgoingExtension(e.local, uriTransformer),
						profileLocation: transformOutgoingURI(e.profileLocation, uriTransformer)
					};
				});
			consoleObservableLogger.debug(`<<< Exiting listen(context=${context},event=${event})`);
			}
		}

		throw new Error('Invalid listen');
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	async call(context: any, command: string, args?: any): Promise<any> {
		const uriTransformer: IURITransformer | null = this.getUriTransformer(context);
		switch (command) {
			case 'zip': {
				const extension = transformIncomingExtension(args[0], uriTransformer);
				const uri = await this.service.zip(extension);
				return transformOutgoingURI(uri, uriTransformer);
			}
			case 'install': {
				return this.service.install(transformIncomingURI(args[0], uriTransformer), transformIncomingOptions(args[1], uriTransformer));
			}
			case 'installFromLocation': {
				return this.service.installFromLocation(transformIncomingURI(args[0], uriTransformer), transformIncomingURI(args[1], uriTransformer));
			}
			case 'installExtensionsFromProfile': {
				return this.service.installExtensionsFromProfile(args[0], transformIncomingURI(args[1], uriTransformer), transformIncomingURI(args[2], uriTransformer));
			}
			case 'getManifest': {
				return this.service.getManifest(transformIncomingURI(args[0], uriTransformer));
			}
			case 'getTargetPlatform': {
				return this.service.getTargetPlatform();
			}
			case 'installFromGallery': {
				return this.service.installFromGallery(args[0], transformIncomingOptions(args[1], uriTransformer));
			}
			case 'installGalleryExtensions': {
				const arg: InstallExtensionInfo[] = args[0];
				return this.service.installGalleryExtensions(arg.map(({ extension, options }) => ({ extension, options: transformIncomingOptions(options, uriTransformer) ?? {} })));
			}
			case 'uninstall': {
				return this.service.uninstall(transformIncomingExtension(args[0], uriTransformer), transformIncomingOptions(args[1], uriTransformer));
			}
			case 'uninstallExtensions': {
				const arg: UninstallExtensionInfo[] = args[0];
				return this.service.uninstallExtensions(arg.map(({ extension, options }) => ({ extension: transformIncomingExtension(extension, uriTransformer), options: transformIncomingOptions(options, uriTransformer) })));
			}
			case 'getInstalled': {
				const extensions = await this.service.getInstalled(args[0], transformIncomingURI(args[1], uriTransformer), args[2], args[3]);
				return extensions.map(e => transformOutgoingExtension(e, uriTransformer));
			}
			case 'toggleApplicationScope': {
				const extension = await this.service.toggleApplicationScope(transformIncomingExtension(args[0], uriTransformer), transformIncomingURI(args[1], uriTransformer));
				return transformOutgoingExtension(extension, uriTransformer);
			}
			case 'copyExtensions': {
				return this.service.copyExtensions(transformIncomingURI(args[0], uriTransformer), transformIncomingURI(args[1], uriTransformer));
			}
			case 'updateMetadata': {
				const e = await this.service.updateMetadata(transformIncomingExtension(args[0], uriTransformer), args[1], transformIncomingURI(args[2], uriTransformer));
				return transformOutgoingExtension(e, uriTransformer);
			}
			case 'resetPinnedStateForAllUserExtensions': {
				return this.service.resetPinnedStateForAllUserExtensions(args[0]);
			}
			case 'getExtensionsControlManifest': {
				return this.service.getExtensionsControlManifest();
			}
			case 'download': {
				return this.service.download(args[0], args[1], args[2]);
			}
			case 'cleanUp': {
				return this.service.cleanUp();
			consoleObservableLogger.debug(`<<< Exiting call(context=${context},command=${command},args=${args})`);
			}
		}

		throw new Error('Invalid call');
	}
}

export interface ExtensionEventResult {
	readonly profileLocation: URI;
	readonly local?: ILocalExtension;
	readonly applicationScoped?: boolean;
}

export class ExtensionManagementChannelClient extends CommontExtensionManagementService implements IExtensionManagementService {

	declare readonly _serviceBrand: undefined;

	protected readonly _onInstallExtension = this._register(new Emitter<InstallExtensionEvent>());
	get onInstallExtension() { return this._onInstallExtension.event; }

	protected readonly _onDidInstallExtensions = this._register(new Emitter<readonly InstallExtensionResult[]>());
	get onDidInstallExtensions() { return this._onDidInstallExtensions.event; }

	protected readonly _onUninstallExtension = this._register(new Emitter<UninstallExtensionEvent>());
	get onUninstallExtension() { return this._onUninstallExtension.event; }

	protected readonly _onDidUninstallExtension = this._register(new Emitter<DidUninstallExtensionEvent>());
	get onDidUninstallExtension() { return this._onDidUninstallExtension.event; }

	protected readonly _onDidUpdateExtensionMetadata = this._register(new Emitter<DidUpdateExtensionMetadata>());
	get onDidUpdateExtensionMetadata() { return this._onDidUpdateExtensionMetadata.event; }

	constructor(
		private readonly channel: IChannel,
		productService: IProductService,
		allowedExtensionsService: IAllowedExtensionsService,
	) {
		super(productService, allowedExtensionsService);
		consoleObservableLogger.debug(`>>> Entering constructor(channel=${channel},productService=${productService},allowedExtensionsService=${allowedExtensionsService})`);
		this._register(this.channel.listen<InstallExtensionEvent>('onInstallExtension')(e => this.onInstallExtensionEvent({ ...e, source: this.isUriComponents(e.source) ? URI.revive(e.source) : e.source, profileLocation: URI.revive(e.profileLocation) })));
		this._register(this.channel.listen<readonly InstallExtensionResult[]>('onDidInstallExtensions')(results => this.onDidInstallExtensionsEvent(results.map(e => ({ ...e, local: e.local ? transformIncomingExtension(e.local, null) : e.local, source: this.isUriComponents(e.source) ? URI.revive(e.source) : e.source, profileLocation: URI.revive(e.profileLocation) })))));
		this._register(this.channel.listen<UninstallExtensionEvent>('onUninstallExtension')(e => this.onUninstallExtensionEvent({ ...e, profileLocation: URI.revive(e.profileLocation) })));
		this._register(this.channel.listen<DidUninstallExtensionEvent>('onDidUninstallExtension')(e => this.onDidUninstallExtensionEvent({ ...e, profileLocation: URI.revive(e.profileLocation) })));
		this._register(this.channel.listen<DidUpdateExtensionMetadata>('onDidUpdateExtensionMetadata')(e => this.onDidUpdateExtensionMetadataEvent({ profileLocation: URI.revive(e.profileLocation), local: transformIncomingExtension(e.local, null) })));
		consoleObservableLogger.debug(`<<< Exiting constructor(channel=${channel},productService=${productService},allowedExtensionsService=${allowedExtensionsService})`);
	}

	protected onInstallExtensionEvent(event: InstallExtensionEvent): void {
		consoleObservableLogger.debug(`>>> Entering onInstallExtensionEvent(event=${event})`);
		this._onInstallExtension.fire(event);
		consoleObservableLogger.debug(`<<< Exiting onInstallExtensionEvent(event=${event})`);
	}

	protected onDidInstallExtensionsEvent(results: readonly InstallExtensionResult[]): void {
		consoleObservableLogger.debug(`>>> Entering onDidInstallExtensionsEvent(results=${results})`);
		this._onDidInstallExtensions.fire(results);
		consoleObservableLogger.debug(`<<< Exiting onDidInstallExtensionsEvent(results=${results})`);
	}

	protected onUninstallExtensionEvent(event: UninstallExtensionEvent): void {
		consoleObservableLogger.debug(`>>> Entering onUninstallExtensionEvent(event=${event})`);
		this._onUninstallExtension.fire(event);
		consoleObservableLogger.debug(`<<< Exiting onUninstallExtensionEvent(event=${event})`);
	}

	protected onDidUninstallExtensionEvent(event: DidUninstallExtensionEvent): void {
		consoleObservableLogger.debug(`>>> Entering onDidUninstallExtensionEvent(event=${event})`);
		this._onDidUninstallExtension.fire(event);
		consoleObservableLogger.debug(`<<< Exiting onDidUninstallExtensionEvent(event=${event})`);
	}

	protected onDidUpdateExtensionMetadataEvent(event: DidUpdateExtensionMetadata): void {
		consoleObservableLogger.debug(`>>> Entering onDidUpdateExtensionMetadataEvent(event=${event})`);
		this._onDidUpdateExtensionMetadata.fire(event);
		consoleObservableLogger.debug(`<<< Exiting onDidUpdateExtensionMetadataEvent(event=${event})`);
	}

	private isUriComponents(obj: unknown): obj is UriComponents {
		if (!obj) {
			consoleObservableLogger.debug(`>>> Entering isUriComponents(obj=${obj})`);
			consoleObservableLogger.debug(`<<< Exiting isUriComponents(obj=${obj})`);
			return false;
		}
		const thing = obj as UriComponents | undefined;
		return typeof thing?.path === 'string' &&
			typeof thing?.scheme === 'string';
	}

	protected _targetPlatformPromise: Promise<TargetPlatform> | undefined;
	getTargetPlatform(): Promise<TargetPlatform> {
		if (!this._targetPlatformPromise) {
			consoleObservableLogger.debug('>>> Entering getTargetPlatform()');
			consoleObservableLogger.debug('<<< Exiting getTargetPlatform()');
			this._targetPlatformPromise = this.channel.call<TargetPlatform>('getTargetPlatform');
		}
		return this._targetPlatformPromise;
	}

	zip(extension: ILocalExtension): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering zip(extension=${extension})`);
		consoleObservableLogger.debug(`<<< Exiting zip(extension=${extension})`);
		return Promise.resolve(this.channel.call<UriComponents>('zip', [extension]).then(result => URI.revive(result)));
	}

	install(vsix: URI, options?: InstallOptions): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering install(vsix=${vsix},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting install(vsix=${vsix},options=${options})`);
		return Promise.resolve(this.channel.call<ILocalExtension>('install', [vsix, options])).then(local => transformIncomingExtension(local, null));
	}

	installFromLocation(location: URI, profileLocation: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering installFromLocation(location=${location},profileLocation=${profileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting installFromLocation(location=${location},profileLocation=${profileLocation})`);
		return Promise.resolve(this.channel.call<ILocalExtension>('installFromLocation', [location, profileLocation])).then(local => transformIncomingExtension(local, null));
	}

	async installExtensionsFromProfile(extensions: IExtensionIdentifier[], fromProfileLocation: URI, toProfileLocation: URI): Promise<ILocalExtension[]> {
		consoleObservableLogger.debug(`>>> Entering installExtensionsFromProfile(extensions=${extensions},fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		const result = await this.channel.call<ILocalExtension[]>('installExtensionsFromProfile', [extensions, fromProfileLocation, toProfileLocation]);
		consoleObservableLogger.debug(`installExtensionsFromProfile(extensions=${extensions},fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting installExtensionsFromProfile(extensions=${extensions},fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		return result.map(local => transformIncomingExtension(local, null));
	}

	getManifest(vsix: URI): Promise<IExtensionManifest> {
		consoleObservableLogger.debug(`>>> Entering getManifest(vsix=${vsix})`);
		consoleObservableLogger.debug(`<<< Exiting getManifest(vsix=${vsix})`);
		return Promise.resolve(this.channel.call<IExtensionManifest>('getManifest', [vsix]));
	}

	installFromGallery(extension: IGalleryExtension, installOptions?: InstallOptions): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering installFromGallery(extension=${extension},installOptions=${installOptions})`);
		consoleObservableLogger.debug(`<<< Exiting installFromGallery(extension=${extension},installOptions=${installOptions})`);
		return Promise.resolve(this.channel.call<ILocalExtension>('installFromGallery', [extension, installOptions])).then(local => transformIncomingExtension(local, null));
	}

	async installGalleryExtensions(extensions: InstallExtensionInfo[]): Promise<InstallExtensionResult[]> {
		consoleObservableLogger.debug(`>>> Entering installGalleryExtensions(extensions=${extensions})`);
		const results = await this.channel.call<InstallExtensionResult[]>('installGalleryExtensions', [extensions]);
		consoleObservableLogger.debug(`installGalleryExtensions(extensions=${extensions}): results → ${results}`);
		consoleObservableLogger.debug(`<<< Exiting installGalleryExtensions(extensions=${extensions})`);
		return results.map(e => ({ ...e, local: e.local ? transformIncomingExtension(e.local, null) : e.local, source: this.isUriComponents(e.source) ? URI.revive(e.source) : e.source, profileLocation: URI.revive(e.profileLocation) }));
	}

	uninstall(extension: ILocalExtension, options?: UninstallOptions): Promise<void> {
		if (extension.isWorkspaceScoped) {
			consoleObservableLogger.debug(`>>> Entering uninstall(extension=${extension},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting uninstall(extension=${extension},options=${options})`);
			throw new Error('Cannot uninstall a workspace extension');
		}
		return Promise.resolve(this.channel.call<void>('uninstall', [extension, options]));
	}

	uninstallExtensions(extensions: UninstallExtensionInfo[]): Promise<void> {
		if (extensions.some(e => e.extension.isWorkspaceScoped)) {
			consoleObservableLogger.debug(`>>> Entering uninstallExtensions(extensions=${extensions})`);
		consoleObservableLogger.debug(`<<< Exiting uninstallExtensions(extensions=${extensions})`);
			throw new Error('Cannot uninstall a workspace extension');
		}
		return Promise.resolve(this.channel.call<void>('uninstallExtensions', [extensions]));

	}

	getInstalled(type: ExtensionType | null = null, extensionsProfileResource?: URI, productVersion?: IProductVersion): Promise<ILocalExtension[]> {
		consoleObservableLogger.debug(`>>> Entering getInstalled(type=${type},extensionsProfileResource=${extensionsProfileResource},productVersion=${productVersion})`);
		consoleObservableLogger.debug(`<<< Exiting getInstalled(type=${type},extensionsProfileResource=${extensionsProfileResource},productVersion=${productVersion})`);
		return Promise.resolve(this.channel.call<ILocalExtension[]>('getInstalled', [type, extensionsProfileResource, productVersion, language]))
			.then(extensions => extensions.map(extension => transformIncomingExtension(extension, null)));
	}

	updateMetadata(local: ILocalExtension, metadata: Partial<Metadata>, extensionsProfileResource?: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering updateMetadata(local=${local},metadata=${metadata},extensionsProfileResource=${extensionsProfileResource})`);
		consoleObservableLogger.debug(`<<< Exiting updateMetadata(local=${local},metadata=${metadata},extensionsProfileResource=${extensionsProfileResource})`);
		return Promise.resolve(this.channel.call<ILocalExtension>('updateMetadata', [local, metadata, extensionsProfileResource]))
			.then(extension => transformIncomingExtension(extension, null));
	}

	resetPinnedStateForAllUserExtensions(pinned: boolean): Promise<void> {
		return this.channel.call<void>('resetPinnedStateForAllUserExtensions', [pinned]);
	}

	toggleApplicationScope(local: ILocalExtension, fromProfileLocation: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering toggleApplicationScope(local=${local},fromProfileLocation=${fromProfileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting toggleApplicationScope(local=${local},fromProfileLocation=${fromProfileLocation})`);
		return this.channel.call<ILocalExtension>('toggleApplicationScope', [local, fromProfileLocation])
			.then(extension => transformIncomingExtension(extension, null));
	}

	copyExtensions(fromProfileLocation: URI, toProfileLocation: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copyExtensions(fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting copyExtensions(fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		return this.channel.call<void>('copyExtensions', [fromProfileLocation, toProfileLocation]);
	}

	getExtensionsControlManifest(): Promise<IExtensionsControlManifest> {
		consoleObservableLogger.debug('>>> Entering getExtensionsControlManifest()');
		consoleObservableLogger.debug('<<< Exiting getExtensionsControlManifest()');
		return Promise.resolve(this.channel.call<IExtensionsControlManifest>('getExtensionsControlManifest'));
	}

	async download(extension: IGalleryExtension, operation: InstallOperation, donotVerifySignature: boolean): Promise<URI> {
		const result = await this.channel.call<UriComponents>('download', [extension, operation, donotVerifySignature]);
		return URI.revive(result);
	}

	async cleanUp(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering cleanUp()');
		consoleObservableLogger.debug('<<< Exiting cleanUp()');
		return this.channel.call('cleanUp');
	}

	registerParticipant() { throw new Error('Not Supported'); }
}

export class ExtensionTipsChannel implements IServerChannel {

	constructor(private service: IExtensionTipsService) {
	consoleObservableLogger.debug(`>>> Entering constructor(IExtensionTipsService=${IExtensionTipsService})`);
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	listen(context: any, event: string): Event<any> {
		throw new Error('Invalid listen');
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	call(context: any, command: string, args?: any): Promise<any> {
		switch (command) {
			case 'getConfigBasedTips': return this.service.getConfigBasedTips(URI.revive(args[0]));
			case 'getImportantExecutableBasedTips': return this.service.getImportantExecutableBasedTips();
			case 'getOtherExecutableBasedTips': return this.service.getOtherExecutableBasedTips();
		}

		throw new Error('Invalid call');
	}
}
