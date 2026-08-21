consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILocalExtension, IGalleryExtension, InstallOptions, UninstallOptions, Metadata, InstallExtensionResult, InstallExtensionInfo, IProductVersion, UninstallExtensionInfo, DidUninstallExtensionEvent, DidUpdateExtensionMetadata, InstallExtensionEvent, UninstallExtensionEvent, IAllowedExtensionsService } from '../../../../platform/extensionManagement/common/extensionManagement.js';
import { URI } from '../../../../base/common/uri.js';
import { ExtensionIdentifier, ExtensionType, IExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { ExtensionManagementChannelClient as BaseExtensionManagementChannelClient } from '../../../../platform/extensionManagement/common/extensionManagementIpc.js';
import { IChannel } from '../../../../base/parts/ipc/common/ipc.js';
import { DidChangeUserDataProfileEvent, IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import { Emitter } from '../../../../base/common/event.js';
import { delta } from '../../../../base/common/arrays.js';
import { compare } from '../../../../base/common/strings.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { DidChangeProfileEvent, IProfileAwareExtensionManagementService } from './extensionManagement.js';
import { IProductService } from '../../../../platform/product/common/productService.js';

export abstract class ProfileAwareExtensionManagementChannelClient extends BaseExtensionManagementChannelClient implements IProfileAwareExtensionManagementService {

	private readonly _onDidChangeProfile = this._register(new Emitter<{ readonly added: ILocalExtension[]; readonly removed: ILocalExtension[] }>());
	readonly onDidChangeProfile = this._onDidChangeProfile.event;

	private readonly _onDidProfileAwareInstallExtensions = this._register(new Emitter<readonly InstallExtensionResult[]>());
	get onProfileAwareDidInstallExtensions() { return this._onDidProfileAwareInstallExtensions.event; }

	private readonly _onDidProfileAwareUninstallExtension = this._register(new Emitter<DidUninstallExtensionEvent>());
	get onProfileAwareDidUninstallExtension() { return this._onDidProfileAwareUninstallExtension.event; }

	private readonly _onDidProfileAwareUpdateExtensionMetadata = this._register(new Emitter<DidUpdateExtensionMetadata>());
	get onProfileAwareDidUpdateExtensionMetadata() { return this._onDidProfileAwareUpdateExtensionMetadata.event; }

	constructor(channel: IChannel,
		productService: IProductService,
		allowedExtensionsService: IAllowedExtensionsService,
		protected readonly userDataProfileService: IUserDataProfileService,
		protected readonly uriIdentityService: IUriIdentityService,
	) {
		super(channel, productService, allowedExtensionsService);
		this._register(userDataProfileService.onDidChangeCurrentProfile(e => {
			if (!this.uriIdentityService.extUri.isEqual(e.previous.extensionsResource, e.profile.extensionsResource)) {
				e.join(this.whenProfileChanged(e));
			}
		}));
	}

	protected override async onInstallExtensionEvent(data: InstallExtensionEvent): Promise<void> {
		const result = this.filterEvent(data.profileLocation, data.applicationScoped ?? false);
		consoleObservableLogger.debug(`onInstallExtensionEvent(data=${data}): result → ${result}`);
		if (result instanceof Promise ? await result : result) {
			consoleObservableLogger.debug(`>>> Entering onInstallExtensionEvent(data=${data})`);
			this._onInstallExtension.fire(data);
			consoleObservableLogger.debug(`<<< Exiting onInstallExtensionEvent(data=${data})`);
		}
	}

	protected override async onDidInstallExtensionsEvent(results: readonly InstallExtensionResult[]): Promise<void> {
		const filtered = [];
		for (const e of results) {
			consoleObservableLogger.debug(`>>> Entering onDidInstallExtensionsEvent(results=${results})`);
			const result = this.filterEvent(e.profileLocation, e.applicationScoped ?? e.local?.isApplicationScoped ?? false);
			if (result instanceof Promise ? await result : result) {
				filtered.push(e);
			}
		}
		if (filtered.length) {
			this._onDidInstallExtensions.fire(filtered);
		}
		this._onDidProfileAwareInstallExtensions.fire(results);
	}

	protected override async onUninstallExtensionEvent(data: UninstallExtensionEvent): Promise<void> {
		const result = this.filterEvent(data.profileLocation, data.applicationScoped ?? false);
		consoleObservableLogger.debug(`onUninstallExtensionEvent(data=${data}): result → ${result}`);
		if (result instanceof Promise ? await result : result) {
			consoleObservableLogger.debug(`>>> Entering onUninstallExtensionEvent(data=${data})`);
			this._onUninstallExtension.fire(data);
			consoleObservableLogger.debug(`<<< Exiting onUninstallExtensionEvent(data=${data})`);
		}
	}

	protected override async onDidUninstallExtensionEvent(data: DidUninstallExtensionEvent): Promise<void> {
		const result = this.filterEvent(data.profileLocation, data.applicationScoped ?? false);
		if (result instanceof Promise ? await result : result) {
			consoleObservableLogger.debug(`>>> Entering onDidUninstallExtensionEvent(data=${data})`);
			this._onDidUninstallExtension.fire(data);
		}
		this._onDidProfileAwareUninstallExtension.fire(data);
	}

	protected override async onDidUpdateExtensionMetadataEvent(data: DidUpdateExtensionMetadata): Promise<void> {
		const result = this.filterEvent(data.profileLocation, data.local?.isApplicationScoped ?? false);
		if (result instanceof Promise ? await result : result) {
			consoleObservableLogger.debug(`>>> Entering onDidUpdateExtensionMetadataEvent(data=${data})`);
			this._onDidUpdateExtensionMetadata.fire(data);
		}
		this._onDidProfileAwareUpdateExtensionMetadata.fire(data);
	}

	override async install(vsix: URI, installOptions?: InstallOptions): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering install(vsix=${vsix},installOptions=${installOptions})`);
		installOptions = { ...installOptions, profileLocation: await this.getProfileLocation(installOptions?.profileLocation) };
		consoleObservableLogger.debug(`install(vsix=${vsix},installOptions=${installOptions}): installOptions → ${installOptions}`);
		return super.install(vsix, installOptions);
	}

	override async installFromLocation(location: URI, profileLocation: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering installFromLocation(location=${location},profileLocation=${profileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting installFromLocation(location=${location},profileLocation=${profileLocation})`);
		return super.installFromLocation(location, await this.getProfileLocation(profileLocation));
	}

	override async installFromGallery(extension: IGalleryExtension, installOptions?: InstallOptions): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering installFromGallery(extension=${extension},installOptions=${installOptions})`);
		installOptions = { ...installOptions, profileLocation: await this.getProfileLocation(installOptions?.profileLocation) };
		consoleObservableLogger.debug(`installFromGallery(extension=${extension},installOptions=${installOptions}): installOptions → ${installOptions}`);
		return super.installFromGallery(extension, installOptions);
	}

	override async installGalleryExtensions(extensions: InstallExtensionInfo[]): Promise<InstallExtensionResult[]> {
		const infos: InstallExtensionInfo[] = [];
		for (const extension of extensions) {
			consoleObservableLogger.debug(`>>> Entering installGalleryExtensions(extensions=${extensions})`);
			consoleObservableLogger.debug(`<<< Exiting installGalleryExtensions(extensions=${extensions})`);
			infos.push({ ...extension, options: { ...extension.options, profileLocation: await this.getProfileLocation(extension.options?.profileLocation) } });
		}
		return super.installGalleryExtensions(infos);
	}

	override async uninstall(extension: ILocalExtension, options?: UninstallOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering uninstall(extension=${extension},options=${options})`);
		options = { ...options, profileLocation: await this.getProfileLocation(options?.profileLocation) };
		consoleObservableLogger.debug(`uninstall(extension=${extension},options=${options}): options → ${options}`);
		return super.uninstall(extension, options);
	}

	override async uninstallExtensions(extensions: UninstallExtensionInfo[]): Promise<void> {
		const infos: UninstallExtensionInfo[] = [];
		for (const { extension, options } of extensions) {
			consoleObservableLogger.debug(`>>> Entering uninstallExtensions(extensions=${extensions})`);
			consoleObservableLogger.debug(`<<< Exiting uninstallExtensions(extensions=${extensions})`);
			infos.push({ extension, options: { ...options, profileLocation: await this.getProfileLocation(options?.profileLocation) } });
		}
		return super.uninstallExtensions(infos);
	}

	override async getInstalled(type: ExtensionType | null = null, extensionsProfileResource?: URI, productVersion?: IProductVersion): Promise<ILocalExtension[]> {
		consoleObservableLogger.debug(`>>> Entering getInstalled(type=${type},extensionsProfileResource=${extensionsProfileResource},productVersion=${productVersion})`);
		consoleObservableLogger.debug(`<<< Exiting getInstalled(type=${type},extensionsProfileResource=${extensionsProfileResource},productVersion=${productVersion})`);
		return super.getInstalled(type, await this.getProfileLocation(extensionsProfileResource), productVersion);
	}

	override async updateMetadata(local: ILocalExtension, metadata: Partial<Metadata>, extensionsProfileResource?: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering updateMetadata(local=${local},metadata=${metadata},extensionsProfileResource=${extensionsProfileResource})`);
		consoleObservableLogger.debug(`<<< Exiting updateMetadata(local=${local},metadata=${metadata},extensionsProfileResource=${extensionsProfileResource})`);
		return super.updateMetadata(local, metadata, await this.getProfileLocation(extensionsProfileResource));
	}

	override async toggleApplicationScope(local: ILocalExtension, fromProfileLocation: URI): Promise<ILocalExtension> {
		consoleObservableLogger.debug(`>>> Entering toggleApplicationScope(local=${local},fromProfileLocation=${fromProfileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting toggleApplicationScope(local=${local},fromProfileLocation=${fromProfileLocation})`);
		return super.toggleApplicationScope(local, await this.getProfileLocation(fromProfileLocation));
	}

	override async copyExtensions(fromProfileLocation: URI, toProfileLocation: URI): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering copyExtensions(fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting copyExtensions(fromProfileLocation=${fromProfileLocation},toProfileLocation=${toProfileLocation})`);
		return super.copyExtensions(await this.getProfileLocation(fromProfileLocation), await this.getProfileLocation(toProfileLocation));
	}

	private async whenProfileChanged(e: DidChangeUserDataProfileEvent): Promise<void> {
		const previousProfileLocation = await this.getProfileLocation(e.previous.extensionsResource);
		consoleObservableLogger.debug(`whenProfileChanged(e=${e}): previousProfileLocation → ${previousProfileLocation}`);
		const currentProfileLocation = await this.getProfileLocation(e.profile.extensionsResource);
		consoleObservableLogger.debug(`whenProfileChanged(e=${e}): currentProfileLocation → ${currentProfileLocation}`);

		if (this.uriIdentityService.extUri.isEqual(previousProfileLocation, currentProfileLocation)) {
			consoleObservableLogger.debug(`>>> Entering whenProfileChanged(e=${e})`);
			return;
		}

		const eventData = await this.switchExtensionsProfile(previousProfileLocation, currentProfileLocation);
		this._onDidChangeProfile.fire(eventData);
		consoleObservableLogger.debug(`whenProfileChanged(e=${e}): eventData → ${eventData}`);
	}

	protected async switchExtensionsProfile(previousProfileLocation: URI, currentProfileLocation: URI, preserveExtensions?: ExtensionIdentifier[]): Promise<DidChangeProfileEvent> {
		const oldExtensions = await this.getInstalled(ExtensionType.User, previousProfileLocation);
		consoleObservableLogger.debug(`switchExtensionsProfile(previousProfileLocation=${previousProfileLocation},currentProfileLocation=${currentProfileLocation},preserveExtensions=${preserveExtensions}): oldExtensions → ${oldExtensions}`);
		const newExtensions = await this.getInstalled(ExtensionType.User, currentProfileLocation);
		consoleObservableLogger.debug(`switchExtensionsProfile(previousProfileLocation=${previousProfileLocation},currentProfileLocation=${currentProfileLocation},preserveExtensions=${preserveExtensions}): newExtensions → ${newExtensions}`);
		if (preserveExtensions?.length) {
			consoleObservableLogger.debug(`>>> Entering switchExtensionsProfile(previousProfileLocation=${previousProfileLocation},currentProfileLocation=${currentProfileLocation},preserveExtensions=${preserveExtensions})`);
			const extensionsToInstall: IExtensionIdentifier[] = [];
			for (const extension of oldExtensions) {
				if (preserveExtensions.some(id => ExtensionIdentifier.equals(extension.identifier.id, id)) &&
					!newExtensions.some(e => ExtensionIdentifier.equals(e.identifier.id, extension.identifier.id))) {
					extensionsToInstall.push(extension.identifier);
				}
			}
			if (extensionsToInstall.length) {
				await this.installExtensionsFromProfile(extensionsToInstall, previousProfileLocation, currentProfileLocation);
				consoleObservableLogger.debug(`<<< Exiting switchExtensionsProfile(previousProfileLocation=${previousProfileLocation},currentProfileLocation=${currentProfileLocation},preserveExtensions=${preserveExtensions})`);
			}
		}
		return delta(oldExtensions, newExtensions, (a, b) => compare(`${ExtensionIdentifier.toKey(a.identifier.id)}@${a.manifest.version}`, `${ExtensionIdentifier.toKey(b.identifier.id)}@${b.manifest.version}`));
	}

	protected getProfileLocation(profileLocation: URI): Promise<URI>;
	protected getProfileLocation(profileLocation?: URI): Promise<URI | undefined>;
	protected async getProfileLocation(profileLocation?: URI): Promise<URI | undefined> {
		consoleObservableLogger.debug(`>>> Entering getProfileLocation(profileLocation=${profileLocation})`);
		consoleObservableLogger.debug(`<<< Exiting getProfileLocation(profileLocation=${profileLocation})`);
		return profileLocation ?? this.userDataProfileService.currentProfile.extensionsResource;
	}

	protected abstract filterEvent(profileLocation: URI, isApplicationScoped: boolean): boolean | Promise<boolean>;
}
