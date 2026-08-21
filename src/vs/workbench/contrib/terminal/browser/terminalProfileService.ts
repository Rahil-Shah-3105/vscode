/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as arrays from '../../../../base/common/arrays.js';
import * as objects from '../../../../base/common/objects.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { AutoOpenBarrier } from '../../../../base/common/async.js';
import { throttle } from '../../../../base/common/decorators.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { isMacintosh, isWeb, isWindows, OperatingSystem, OS } from '../../../../base/common/platform.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ITerminalProfile, IExtensionTerminalProfile, TerminalSettingPrefix, TerminalSettingId, ITerminalProfileObject, IShellLaunchConfig, ITerminalExecutable } from '../../../../platform/terminal/common/terminal.js';
import { registerTerminalDefaultProfileConfiguration } from '../../../../platform/terminal/common/terminalPlatformConfiguration.js';
import { terminalIconsEqual, terminalProfileArgsMatch } from '../../../../platform/terminal/common/terminalProfiles.js';
import { ITerminalInstanceService } from './terminal.js';
import { refreshTerminalActions } from './terminalActions.js';
import { IRegisterContributedProfileArgs, ITerminalProfileProvider, ITerminalProfileService } from '../common/terminal.js';
import { TerminalContextKeys } from '../common/terminalContextKey.js';
import { ITerminalContributionService } from '../common/terminalExtensionPoints.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { hasKey, isString } from '../../../../base/common/types.js';

/*
 * Links TerminalService with TerminalProfileResolverService
 * and keeps the available terminal profiles updated
 */
export class TerminalProfileService extends Disposable implements ITerminalProfileService {
	declare _serviceBrand: undefined;

	private _webExtensionContributedProfileContextKey: IContextKey<boolean>;
	private _profilesReadyBarrier: AutoOpenBarrier | undefined;
	private _profilesReadyPromise: Promise<void>;
	private _availableProfiles: ITerminalProfile[] | undefined;
	private _automationProfile: unknown;
	private _contributedProfiles: IExtensionTerminalProfile[] = [];
	private readonly _internalContributedProfiles: IExtensionTerminalProfile[] = [];
	private _defaultProfileName?: string;
	private _platformConfigJustRefreshed = false;
	private readonly _refreshTerminalActionsDisposable = this._register(new MutableDisposable());
	private readonly _profileProviders: Map</*ext id*/string, Map</*provider id*/string, ITerminalProfileProvider>> = new Map();
	private _defaultProfileOverride: { extensionIdentifier: string; id: string } | undefined;

	private readonly _onDidChangeAvailableProfiles = this._register(new Emitter<ITerminalProfile[]>());
	get onDidChangeAvailableProfiles(): Event<ITerminalProfile[]> { return this._onDidChangeAvailableProfiles.event; }

	get profilesReady(): Promise<void> { return this._profilesReadyPromise; }
	get availableProfiles(): ITerminalProfile[] {
		if (!this._platformConfigJustRefreshed) {
			this.refreshAvailableProfiles();
		}
		return this._availableProfiles || [];
	}
	get contributedProfiles(): IExtensionTerminalProfile[] {
		const userConfiguredProfileNames = this._availableProfiles?.map(p => p.profileName) || [];
		// Allow a user defined profile to override an extension contributed profile with the same name
		return this._contributedProfiles?.filter(p => !userConfiguredProfileNames.includes(p.title)) || [];
	}

	constructor(
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@ITerminalContributionService private readonly _terminalContributionService: ITerminalContributionService,
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IRemoteAgentService private _remoteAgentService: IRemoteAgentService,
		@IWorkbenchEnvironmentService private readonly _environmentService: IWorkbenchEnvironmentService,
		@ITerminalInstanceService private readonly _terminalInstanceService: ITerminalInstanceService
	) {
		super();

		// in web, we don't want to show the dropdown unless there's a web extension
		// that contributes a profile
		this._register(this._extensionService.onDidChangeExtensions(() => this.refreshAvailableProfiles()));

		this._webExtensionContributedProfileContextKey = TerminalContextKeys.webExtensionContributedProfile.bindTo(this._contextKeyService);
		this._updateWebContextKey();
		this._profilesReadyPromise = this._remoteAgentService.getEnvironment()
			.then(() => {
				// Wait up to 20 seconds for profiles to be ready so it's assured that we know the actual
				// default terminal before launching the first terminal. This isn't expected to ever take
				// this long.
				this._profilesReadyBarrier = new AutoOpenBarrier(20000);
				return this._profilesReadyBarrier.wait().then(() => { });
			});
		this.refreshAvailableProfiles();
		this._setupConfigListener();
	}

	private async _setupConfigListener(): Promise<void> {
		const platformKey = await this.getPlatformKey();
		consoleObservableLogger.debug(`_setupConfigListener(): platformKey → ${platformKey}`);

		this._register(this._configurationService.onDidChangeConfiguration(async e => {
			consoleObservableLogger.debug('>>> Entering _setupConfigListener()');
			if (e.affectsConfiguration(TerminalSettingPrefix.AutomationProfile + platformKey) ||
				e.affectsConfiguration(TerminalSettingPrefix.DefaultProfile + platformKey) ||
				e.affectsConfiguration(TerminalSettingPrefix.Profiles + platformKey) ||
				e.affectsConfiguration(TerminalSettingId.UseWslProfiles)) {
				if (e.source !== ConfigurationTarget.DEFAULT) {
					// when _refreshPlatformConfig is called within refreshAvailableProfiles
					// on did change configuration is fired. this can lead to an infinite recursion
					this.refreshAvailableProfiles();
					this._platformConfigJustRefreshed = false;
				} else {
					consoleObservableLogger.debug(`_setupConfigListener(): this._platformConfigJustRefreshed → ${this._platformConfigJustRefreshed}`);
					this._platformConfigJustRefreshed = true;
					consoleObservableLogger.debug('<<< Exiting _setupConfigListener()');
				}
			}
		}));
	}

	getDefaultProfileName(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getDefaultProfileName()');
		consoleObservableLogger.debug('<<< Exiting getDefaultProfileName()');
		return this._defaultProfileName;
	}

	getDefaultProfile(os?: OperatingSystem): ITerminalProfile | undefined {
		let defaultProfileName: string | undefined;
		if (os) {
			consoleObservableLogger.debug(`>>> Entering getDefaultProfile(os=${os})`);
			defaultProfileName = this._configurationService.getValue(`${TerminalSettingPrefix.DefaultProfile}${this._getOsKey(os)}`);
			if (!defaultProfileName || !isString(defaultProfileName)) {
				return undefined;
			consoleObservableLogger.debug(`<<< Exiting getDefaultProfile(os=${os})`);
			}
		} else {
			defaultProfileName = this._defaultProfileName;
		}
		if (!defaultProfileName) {
			return undefined;
		}

		// IMPORTANT: Only allow the default profile name to find non-auto detected profiles as
		// to avoid unsafe path profiles being picked up.
		return this.availableProfiles.find(e => e.profileName === defaultProfileName && !e.isAutoDetected);
	}

	private _getOsKey(os: OperatingSystem): string {
		switch (os) {
			case OperatingSystem.Linux: return 'linux';
			case OperatingSystem.Macintosh: return 'osx';
			case OperatingSystem.Windows: return 'windows';
			consoleObservableLogger.debug(`<<< Exiting _getOsKey(os=${os})`);
		}
	}


	@throttle(2000)
	refreshAvailableProfiles(): void {
		consoleObservableLogger.debug('>>> Entering refreshAvailableProfiles()');
		this._refreshAvailableProfilesNow();
		consoleObservableLogger.debug('<<< Exiting refreshAvailableProfiles()');
	}

	protected async _refreshAvailableProfilesNow(): Promise<void> {
		// Profiles
		const profiles = await this._detectProfiles(true);
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): profiles → ${profiles}`);
		const profilesChanged = !arrays.equals(profiles, this._availableProfiles, profilesEqual);
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): profilesChanged → ${profilesChanged}`);
		// Contributed profiles
		const contributedProfilesChanged = await this._updateContributedProfiles();
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): contributedProfilesChanged → ${contributedProfilesChanged}`);
		// Automation profiles
		const platform = await this.getPlatformKey();
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): platform → ${platform}`);
		const automationProfile = this._configurationService.getValue<ITerminalExecutable | null | undefined>(`${TerminalSettingPrefix.AutomationProfile}${platform}`);
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): automationProfile → ${automationProfile}`);
		const automationProfileChanged = !objects.equals(automationProfile, this._automationProfile);
		consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): automationProfileChanged → ${automationProfileChanged}`);
		// Update
		if (profilesChanged || contributedProfilesChanged || automationProfileChanged) {
			consoleObservableLogger.debug('>>> Entering _refreshAvailableProfilesNow()');
			this._availableProfiles = profiles;
			this._automationProfile = automationProfile;
			consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): this._availableProfiles → ${this._availableProfiles}`);
			this._onDidChangeAvailableProfiles.fire(this._availableProfiles);
			this._profilesReadyBarrier!.open();
			consoleObservableLogger.debug(`_refreshAvailableProfilesNow(): this._automationProfile → ${this._automationProfile}`);
			this._updateWebContextKey();
			await this._refreshPlatformConfig(this._availableProfiles);
			consoleObservableLogger.debug('<<< Exiting _refreshAvailableProfilesNow()');
		}
	}

	private async _updateContributedProfiles(): Promise<boolean> {
		const platformKey = await this.getPlatformKey();
		consoleObservableLogger.debug(`_updateContributedProfiles(): platformKey → ${platformKey}`);
		const excludedContributedProfiles: string[] = [];
		const configProfiles: { [key: string]: ITerminalExecutable | null | undefined } = this._configurationService.getValue(TerminalSettingPrefix.Profiles + platformKey);
		for (const [profileName, value] of Object.entries(configProfiles)) {
			consoleObservableLogger.debug('>>> Entering _updateContributedProfiles()');
			if (value === null) {
				excludedContributedProfiles.push(profileName);
			}
		}
		const filteredContributedProfiles = [
			...Array.from(this._terminalContributionService.terminalProfiles.filter(p => !excludedContributedProfiles.includes(p.title))),
			...this._internalContributedProfiles.filter(p => !excludedContributedProfiles.includes(p.title)),
		];
		const contributedProfilesChanged = !arrays.equals(filteredContributedProfiles, this._contributedProfiles, contributedProfilesEqual);
		consoleObservableLogger.debug(`_updateContributedProfiles(): contributedProfilesChanged → ${contributedProfilesChanged}`);
		this._contributedProfiles = filteredContributedProfiles;
		return contributedProfilesChanged;
	}

	getContributedProfileProvider(extensionIdentifier: string, id: string): ITerminalProfileProvider | undefined {
		consoleObservableLogger.debug(`>>> Entering getContributedProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id})`);
		const extMap = this._profileProviders.get(extensionIdentifier);
		consoleObservableLogger.debug(`getContributedProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id}): extMap → ${extMap}`);
		consoleObservableLogger.debug(`<<< Exiting getContributedProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id})`);
		return extMap?.get(id);
	}

	private async _detectProfiles(includeDetectedProfiles?: boolean): Promise<ITerminalProfile[]> {
		// On web without a pty host, getBackend() waits forever for a backend
		// that will never register. Check synchronously first to avoid hanging.
		if (isWeb && !this._environmentService.remoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering _detectProfiles(includeDetectedProfiles=${includeDetectedProfiles})`);
			const hasAnyBackend = [...this._terminalInstanceService.getRegisteredBackends()].length > 0;
			if (!hasAnyBackend) {
				consoleObservableLogger.debug(`_detectProfiles(includeDetectedProfiles=${includeDetectedProfiles}): hasAnyBackend → ${hasAnyBackend}`);
				return this._availableProfiles || [];
			}
		}
		const primaryBackend = await this._terminalInstanceService.getBackend(this._environmentService.remoteAuthority);
		consoleObservableLogger.debug(`_detectProfiles(includeDetectedProfiles=${includeDetectedProfiles}): primaryBackend → ${primaryBackend}`);
		if (!primaryBackend) {
			return this._availableProfiles || [];
		}
		const platform = await this.getPlatformKey();
		consoleObservableLogger.debug(`_detectProfiles(includeDetectedProfiles=${includeDetectedProfiles}): platform → ${platform}`);
		this._defaultProfileName = this._configurationService.getValue(`${TerminalSettingPrefix.DefaultProfile}${platform}`) ?? undefined;
		return primaryBackend.getProfiles(this._configurationService.getValue(`${TerminalSettingPrefix.Profiles}${platform}`), this._defaultProfileName, includeDetectedProfiles);
	}

	private _updateWebContextKey(): void {
		consoleObservableLogger.debug('>>> Entering _updateWebContextKey()');
		this._webExtensionContributedProfileContextKey.set(isWeb && this._contributedProfiles.length > 0);
		consoleObservableLogger.debug('<<< Exiting _updateWebContextKey()');
	}

	private async _refreshPlatformConfig(profiles: ITerminalProfile[]) {
		consoleObservableLogger.debug(`>>> Entering _refreshPlatformConfig(profiles=${profiles})`);
		const env = await this._remoteAgentService.getEnvironment();
		registerTerminalDefaultProfileConfiguration({ os: env?.os || OS, profiles }, this._contributedProfiles);
		consoleObservableLogger.debug(`_refreshPlatformConfig(profiles=${profiles}): env → ${env}`);
		this._refreshTerminalActionsDisposable.value = refreshTerminalActions(profiles);
		consoleObservableLogger.debug(`<<< Exiting _refreshPlatformConfig(profiles=${profiles})`);
	}

	async getPlatformKey(): Promise<string> {
		const env = await this._remoteAgentService.getEnvironment();
		if (env) {
			consoleObservableLogger.debug('>>> Entering getPlatformKey()');
			return env.os === OperatingSystem.Windows ? 'windows' : (env.os === OperatingSystem.Macintosh ? 'osx' : 'linux');
		}
		return isWindows ? 'windows' : (isMacintosh ? 'osx' : 'linux');
	}

	registerTerminalProfileProvider(extensionIdentifier: string, id: string, profileProvider: ITerminalProfileProvider): IDisposable {
		let extMap = this._profileProviders.get(extensionIdentifier);
		consoleObservableLogger.debug(`registerTerminalProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id},profileProvider=${profileProvider}): extMap → ${extMap}`);
		if (!extMap) {
			consoleObservableLogger.debug(`>>> Entering registerTerminalProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id},profileProvider=${profileProvider})`);
			extMap = new Map();
			consoleObservableLogger.debug(`<<< Exiting registerTerminalProfileProvider(extensionIdentifier=${extensionIdentifier},id=${id},profileProvider=${profileProvider})`);
			this._profileProviders.set(extensionIdentifier, extMap);
		}
		extMap.set(id, profileProvider);
		return toDisposable(() => this._profileProviders.delete(id));
	}

	async registerContributedProfile(args: IRegisterContributedProfileArgs): Promise<void> {
		const platformKey = await this.getPlatformKey();
		consoleObservableLogger.debug(`registerContributedProfile(args=${args}): platformKey → ${platformKey}`);
		const profilesConfig = await this._configurationService.getValue(`${TerminalSettingPrefix.Profiles}${platformKey}`);
		if (typeof profilesConfig === 'object') {
			consoleObservableLogger.debug(`>>> Entering registerContributedProfile(args=${args})`);
			const newProfile: IExtensionTerminalProfile = {
				extensionIdentifier: args.extensionIdentifier,
				icon: args.options.icon,
				id: args.id,
				title: args.title,
				color: args.options.color,
				titleTemplate: args.titleTemplate
			};

			consoleObservableLogger.debug(`<<< Exiting registerContributedProfile(args=${args})`);
			(profilesConfig as { [key: string]: ITerminalProfileObject })[args.title] = newProfile;
		}
		await this._configurationService.updateValue(`${TerminalSettingPrefix.Profiles}${platformKey}`, profilesConfig, ConfigurationTarget.USER);
		return;
	}

	registerInternalContributedProfile(profile: IExtensionTerminalProfile): IDisposable {
		this._internalContributedProfiles.push(profile);
		this.refreshAvailableProfiles();
		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering registerInternalContributedProfile(profile=${profile})`);
			const idx = this._internalContributedProfiles.indexOf(profile);
			if (idx >= 0) {
				consoleObservableLogger.debug(`registerInternalContributedProfile(profile=${profile}): idx → ${idx}`);
				this._internalContributedProfiles.splice(idx, 1);
				this.refreshAvailableProfiles();
				consoleObservableLogger.debug(`<<< Exiting registerInternalContributedProfile(profile=${profile})`);
			}
		});
	}

	overrideDefaultProfile(extensionIdentifier: string, id: string): IDisposable {
		this._defaultProfileOverride = { extensionIdentifier, id };
		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering overrideDefaultProfile(extensionIdentifier=${extensionIdentifier},id=${id})`);
			if (this._defaultProfileOverride?.extensionIdentifier === extensionIdentifier && this._defaultProfileOverride?.id === id) {
				this._defaultProfileOverride = undefined;
				consoleObservableLogger.debug(`<<< Exiting overrideDefaultProfile(extensionIdentifier=${extensionIdentifier},id=${id})`);
			}
		});
		consoleObservableLogger.debug(`overrideDefaultProfile(extensionIdentifier=${extensionIdentifier},id=${id}): this._defaultProfileOverride → ${this._defaultProfileOverride}`);
	}

	async getContributedDefaultProfile(shellLaunchConfig: IShellLaunchConfig): Promise<IExtensionTerminalProfile | undefined> {
		// prevents recursion with the MainThreadTerminalService call to create terminal
		// and defers to the provided launch config when an executable is provided
		if (shellLaunchConfig && !shellLaunchConfig.extHostTerminalId && !hasKey(shellLaunchConfig, { executable: true })) {
			consoleObservableLogger.debug(`>>> Entering getContributedDefaultProfile(shellLaunchConfig=${shellLaunchConfig})`);
			// Programmatic override takes priority over configuration
			if (this._defaultProfileOverride) {
				const overridden = this.contributedProfiles.find(
					p => p.extensionIdentifier === this._defaultProfileOverride!.extensionIdentifier && p.id === this._defaultProfileOverride!.id
				);
				if (overridden) {
					return overridden;
				}
			}
			const key = await this.getPlatformKey();
			consoleObservableLogger.warn(`getContributedDefaultProfile(shellLaunchConfig=${shellLaunchConfig}): key → ${key}`);
			const defaultProfileName = this._configurationService.getValue(`${TerminalSettingPrefix.DefaultProfile}${key}`);
			const contributedDefaultProfile = this.contributedProfiles.find(p => p.title === defaultProfileName);
			consoleObservableLogger.debug(`<<< Exiting getContributedDefaultProfile(shellLaunchConfig=${shellLaunchConfig})`);
			consoleObservableLogger.debug(`getContributedDefaultProfile(shellLaunchConfig=${shellLaunchConfig}): defaultProfileName → ${defaultProfileName}`);
			return contributedDefaultProfile;
		}
		return undefined;
	}
}

function profilesEqual(one: ITerminalProfile, other: ITerminalProfile) {
	consoleObservableLogger.debug(`>>> Entering profilesEqual(one=${one},other=${other})`);
	consoleObservableLogger.debug(`<<< Exiting profilesEqual(one=${one},other=${other})`);
	return one.profileName === other.profileName &&
		terminalProfileArgsMatch(one.args, other.args) &&
		one.color === other.color &&
		terminalIconsEqual(one.icon, other.icon) &&
		one.isAutoDetected === other.isAutoDetected &&
		one.isDefault === other.isDefault &&
		one.overrideName === other.overrideName &&
		one.path === other.path;
}

function contributedProfilesEqual(one: IExtensionTerminalProfile, other: IExtensionTerminalProfile) {
	consoleObservableLogger.debug(`>>> Entering contributedProfilesEqual(one=${one},other=${other})`);
	consoleObservableLogger.debug(`<<< Exiting contributedProfilesEqual(one=${one},other=${other})`);
	return one.extensionIdentifier === other.extensionIdentifier &&
		one.color === other.color &&
		one.icon === other.icon &&
		one.id === other.id &&
		one.title === other.title &&
		one.titleTemplate === other.titleTemplate;
}
