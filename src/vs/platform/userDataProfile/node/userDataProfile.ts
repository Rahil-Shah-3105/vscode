consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriDto } from '../../../base/common/uri.js';
import { INativeEnvironmentService } from '../../environment/common/environment.js';
import { IFileService } from '../../files/common/files.js';
import { ILogService } from '../../log/common/log.js';
import { IStateReadService, IStateService } from '../../state/node/state.js';
import { IUriIdentityService } from '../../uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService, UserDataProfilesService as BaseUserDataProfilesService, StoredUserDataProfile, StoredProfileAssociations } from '../common/userDataProfile.js';
import { isString } from '../../../base/common/types.js';
import { SaveStrategy, StateService } from '../../state/node/stateService.js';

type StoredUserDataProfileState = StoredUserDataProfile & { location: URI | string };

export class UserDataProfilesReadonlyService extends BaseUserDataProfilesService implements IUserDataProfilesService {

	constructor(
		@IStateReadService private readonly stateReadonlyService: IStateReadService,
		@IUriIdentityService uriIdentityService: IUriIdentityService,
		@INativeEnvironmentService protected readonly nativeEnvironmentService: INativeEnvironmentService,
		@IFileService fileService: IFileService,
		@ILogService logService: ILogService,
	) {
		super(nativeEnvironmentService, fileService, uriIdentityService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(stateReadonlyService=${stateReadonlyService},uriIdentityService=${uriIdentityService},nativeEnvironmentService=${nativeEnvironmentService},fileService=${fileService},logService=${logService})`);
	}

	protected override getStoredProfiles(): StoredUserDataProfile[] {
		consoleObservableLogger.debug('>>> Entering getStoredProfiles()');
		const storedProfilesState = this.stateReadonlyService.getItem<UriDto<StoredUserDataProfileState>[]>(UserDataProfilesReadonlyService.PROFILES_KEY, []);
		consoleObservableLogger.debug('<<< Exiting getStoredProfiles()');
		return storedProfilesState.map(p => ({
			...p,
			location: isString(p.location) ? this.uriIdentityService.extUri.joinPath(this.profilesHome, p.location) : URI.revive(p.location),
		}));
	}

	protected override getStoredProfileAssociations(): StoredProfileAssociations {
		consoleObservableLogger.debug('>>> Entering getStoredProfileAssociations()');
		consoleObservableLogger.debug('<<< Exiting getStoredProfileAssociations()');
		return this.stateReadonlyService.getItem<StoredProfileAssociations>(UserDataProfilesReadonlyService.PROFILE_ASSOCIATIONS_KEY, {});
	}

	protected override getDefaultProfileExtensionsLocation(): URI {
		consoleObservableLogger.debug('>>> Entering getDefaultProfileExtensionsLocation()');
		consoleObservableLogger.debug('<<< Exiting getDefaultProfileExtensionsLocation()');
		return this.uriIdentityService.extUri.joinPath(URI.file(this.nativeEnvironmentService.extensionsPath).with({ scheme: this.profilesHome.scheme }), 'extensions.json');
	}

}

export class UserDataProfilesService extends UserDataProfilesReadonlyService implements IUserDataProfilesService {

	constructor(
		@IStateService protected readonly stateService: IStateService,
		@IUriIdentityService uriIdentityService: IUriIdentityService,
		@INativeEnvironmentService environmentService: INativeEnvironmentService,
		@IFileService fileService: IFileService,
		@ILogService logService: ILogService,
	) {
		super(stateService, uriIdentityService, environmentService, fileService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(stateService=${stateService},uriIdentityService=${uriIdentityService},environmentService=${environmentService},fileService=${fileService},logService=${logService})`);
	}

	protected override saveStoredProfiles(storedProfiles: StoredUserDataProfile[]): void {
		if (storedProfiles.length) {
			consoleObservableLogger.debug(`>>> Entering saveStoredProfiles(storedProfiles=${storedProfiles})`);
			consoleObservableLogger.debug(`<<< Exiting saveStoredProfiles(storedProfiles=${storedProfiles})`);
			this.stateService.setItem(UserDataProfilesService.PROFILES_KEY, storedProfiles.map(profile => ({ ...profile, location: this.uriIdentityService.extUri.relativePath(this.profilesHome, profile.location) })));
		} else {
			this.stateService.removeItem(UserDataProfilesService.PROFILES_KEY);
		}
	}

	protected override saveStoredProfileAssociations(storedProfileAssociations: StoredProfileAssociations): void {
		if (storedProfileAssociations.emptyWindows || storedProfileAssociations.workspaces) {
			consoleObservableLogger.debug(`>>> Entering saveStoredProfileAssociations(storedProfileAssociations=${storedProfileAssociations})`);
			consoleObservableLogger.debug(`<<< Exiting saveStoredProfileAssociations(storedProfileAssociations=${storedProfileAssociations})`);
			this.stateService.setItem(UserDataProfilesService.PROFILE_ASSOCIATIONS_KEY, storedProfileAssociations);
		} else {
			this.stateService.removeItem(UserDataProfilesService.PROFILE_ASSOCIATIONS_KEY);
		}
	}
}

export class ServerUserDataProfilesService extends UserDataProfilesService implements IUserDataProfilesService {

	constructor(
		@IUriIdentityService uriIdentityService: IUriIdentityService,
		@INativeEnvironmentService environmentService: INativeEnvironmentService,
		@IFileService fileService: IFileService,
		@ILogService logService: ILogService,
	) {
		super(new StateService(SaveStrategy.IMMEDIATE, environmentService, logService, fileService), uriIdentityService, environmentService, fileService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(uriIdentityService=${uriIdentityService},environmentService=${environmentService},fileService=${fileService},logService=${logService})`);
	}

	override async init(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering init()');
		await (this.stateService as StateService).init();
		consoleObservableLogger.debug('<<< Exiting init()');
		return super.init();
	}

}
