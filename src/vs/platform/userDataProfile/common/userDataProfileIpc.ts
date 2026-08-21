consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { IChannel, IServerChannel } from '../../../base/parts/ipc/common/ipc.js';
import { URI, UriDto } from '../../../base/common/uri.js';
import { DidChangeProfilesEvent, IUserDataProfile, IUserDataProfileOptions, IUserDataProfilesService, IUserDataProfileUpdateOptions, reviveProfile } from './userDataProfile.js';
import { IAnyWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import { IURITransformer, transformIncomingURIs, transformOutgoingURIs } from '../../../base/common/uriIpc.js';
import { Disposable } from '../../../base/common/lifecycle.js';

export class RemoteUserDataProfilesServiceChannel implements IServerChannel {

	constructor(
		private readonly service: IUserDataProfilesService,
		private readonly getUriTransformer: (requestContext: any) => IURITransformer
	) { }

	listen(context: any, event: string): Event<any> {
		const uriTransformer = this.getUriTransformer(context);
		switch (event) {
			case 'onDidChangeProfiles': return Event.map<DidChangeProfilesEvent, DidChangeProfilesEvent>(this.service.onDidChangeProfiles, e => {
				return {
					all: e.all.map(p => transformOutgoingURIs({ ...p }, uriTransformer)),
					added: e.added.map(p => transformOutgoingURIs({ ...p }, uriTransformer)),
					removed: e.removed.map(p => transformOutgoingURIs({ ...p }, uriTransformer)),
					updated: e.updated.map(p => transformOutgoingURIs({ ...p }, uriTransformer))
				};
			});
		}
		throw new Error(`Invalid listen ${event}`);
	}

	async call(context: any, command: string, args?: any): Promise<any> {
		const uriTransformer = this.getUriTransformer(context);
		switch (command) {
			case 'createProfile': {
				const profile = await this.service.createProfile(args[0], args[1], args[2]);
				return transformOutgoingURIs({ ...profile }, uriTransformer);
			}
			case 'updateProfile': {
				let profile = reviveProfile(transformIncomingURIs(args[0], uriTransformer), this.service.profilesHome.scheme);
				profile = await this.service.updateProfile(profile, args[1]);
				return transformOutgoingURIs({ ...profile }, uriTransformer);
			}
			case 'removeProfile': {
				const profile = reviveProfile(transformIncomingURIs(args[0], uriTransformer), this.service.profilesHome.scheme);
				return this.service.removeProfile(profile);
			}
		}
		throw new Error(`Invalid call ${command}`);
	}
}

export class UserDataProfilesService extends Disposable implements IUserDataProfilesService {

	readonly _serviceBrand: undefined;

	get defaultProfile(): IUserDataProfile { return this.profiles[0]; }
	private _profiles: IUserDataProfile[] = [];
	get profiles(): IUserDataProfile[] { return this._profiles; }

	private readonly _onDidChangeProfiles = this._register(new Emitter<DidChangeProfilesEvent>());
	readonly onDidChangeProfiles = this._onDidChangeProfiles.event;

	readonly onDidResetWorkspaces: Event<void>;

	constructor(
		profiles: readonly UriDto<IUserDataProfile>[],
		readonly profilesHome: URI,
		private readonly channel: IChannel,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(profiles=${profiles},profilesHome=${profilesHome},channel=${channel})`);
		this._profiles = profiles.map(profile => reviveProfile(profile, this.profilesHome.scheme));
		this._register(this.channel.listen<DidChangeProfilesEvent>('onDidChangeProfiles')(e => {
			const added = e.added.map(profile => reviveProfile(profile, this.profilesHome.scheme));
			consoleObservableLogger.debug(`constructor(profiles=${profiles},profilesHome=${profilesHome},channel=${channel}): added → ${added}`);
			const removed = e.removed.map(profile => reviveProfile(profile, this.profilesHome.scheme));
			consoleObservableLogger.debug(`constructor(profiles=${profiles},profilesHome=${profilesHome},channel=${channel}): removed → ${removed}`);
			const updated = e.updated.map(profile => reviveProfile(profile, this.profilesHome.scheme));
			consoleObservableLogger.debug(`constructor(profiles=${profiles},profilesHome=${profilesHome},channel=${channel}): updated → ${updated}`);
			this._profiles = e.all.map(profile => reviveProfile(profile, this.profilesHome.scheme));
			this._onDidChangeProfiles.fire({ added, removed, updated, all: this.profiles });
		}));
		consoleObservableLogger.debug(`<<< Exiting constructor(profiles=${profiles},profilesHome=${profilesHome},channel=${channel})`);
		this.onDidResetWorkspaces = this.channel.listen<void>('onDidResetWorkspaces');
	}

	async createNamedProfile(name: string, options?: IUserDataProfileOptions, workspaceIdentifier?: IAnyWorkspaceIdentifier): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering createNamedProfile(name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier})`);
		const result = await this.channel.call<UriDto<IUserDataProfile>>('createNamedProfile', [name, options, workspaceIdentifier]);
		consoleObservableLogger.debug(`createNamedProfile(name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting createNamedProfile(name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier})`);
		return reviveProfile(result, this.profilesHome.scheme);
	}

	async createProfile(id: string, name: string, options?: IUserDataProfileOptions, workspaceIdentifier?: IAnyWorkspaceIdentifier): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering createProfile(id=${id},name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier})`);
		const result = await this.channel.call<UriDto<IUserDataProfile>>('createProfile', [id, name, options, workspaceIdentifier]);
		consoleObservableLogger.debug(`createProfile(id=${id},name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting createProfile(id=${id},name=${name},options=${options},workspaceIdentifier=${workspaceIdentifier})`);
		return reviveProfile(result, this.profilesHome.scheme);
	}

	async createTransientProfile(workspaceIdentifier?: IAnyWorkspaceIdentifier): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering createTransientProfile(workspaceIdentifier=${workspaceIdentifier})`);
		const result = await this.channel.call<UriDto<IUserDataProfile>>('createTransientProfile', [workspaceIdentifier]);
		consoleObservableLogger.debug(`createTransientProfile(workspaceIdentifier=${workspaceIdentifier}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting createTransientProfile(workspaceIdentifier=${workspaceIdentifier})`);
		return reviveProfile(result, this.profilesHome.scheme);
	}

	async setProfileForWorkspace(workspaceIdentifier: IAnyWorkspaceIdentifier, profile: IUserDataProfile): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setProfileForWorkspace(workspaceIdentifier=${workspaceIdentifier},profile=${profile})`);
		await this.channel.call<UriDto<IUserDataProfile>>('setProfileForWorkspace', [workspaceIdentifier, profile]);
		consoleObservableLogger.debug(`<<< Exiting setProfileForWorkspace(workspaceIdentifier=${workspaceIdentifier},profile=${profile})`);
	}

	removeProfile(profile: IUserDataProfile): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering removeProfile(profile=${profile})`);
		consoleObservableLogger.debug(`<<< Exiting removeProfile(profile=${profile})`);
		return this.channel.call('removeProfile', [profile]);
	}

	async updateProfile(profile: IUserDataProfile, updateOptions: IUserDataProfileUpdateOptions): Promise<IUserDataProfile> {
		consoleObservableLogger.debug(`>>> Entering updateProfile(profile=${profile},updateOptions=${updateOptions})`);
		const result = await this.channel.call<UriDto<IUserDataProfile>>('updateProfile', [profile, updateOptions]);
		consoleObservableLogger.debug(`updateProfile(profile=${profile},updateOptions=${updateOptions}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting updateProfile(profile=${profile},updateOptions=${updateOptions})`);
		return reviveProfile(result, this.profilesHome.scheme);
	}

	resetWorkspaces(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering resetWorkspaces()');
		consoleObservableLogger.debug('<<< Exiting resetWorkspaces()');
		return this.channel.call('resetWorkspaces');
	}

	cleanUp(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering cleanUp()');
		consoleObservableLogger.debug('<<< Exiting cleanUp()');
		return this.channel.call('cleanUp');
	}

	cleanUpTransientProfiles(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering cleanUpTransientProfiles()');
		consoleObservableLogger.debug('<<< Exiting cleanUpTransientProfiles()');
		return this.channel.call('cleanUpTransientProfiles');
	}
}
