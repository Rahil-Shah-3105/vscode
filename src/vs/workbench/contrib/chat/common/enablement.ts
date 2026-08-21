consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IObservable, IReader, ITransaction, transaction } from '../../../../base/common/observable.js';
import { ObservableMemento, observableMemento } from '../../../../platform/observable/common/observableMemento.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

export const enum ContributionEnablementState {
	DisabledProfile,
	DisabledWorkspace,
	EnabledProfile,
	EnabledWorkspace,
}

export function isContributionEnabled(state: ContributionEnablementState): boolean {
	consoleObservableLogger.debug(`>>> Entering isContributionEnabled(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting isContributionEnabled(state=${state})`);
	return state === ContributionEnablementState.EnabledProfile || state === ContributionEnablementState.EnabledWorkspace;
}

export function isContributionDisabled(state: ContributionEnablementState): boolean {
	consoleObservableLogger.debug(`>>> Entering isContributionDisabled(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting isContributionDisabled(state=${state})`);
	return !isContributionEnabled(state);
}

export interface IEnablementModel {
	readEnabled(key: string, reader?: IReader): ContributionEnablementState;
	readProfileEnabled(key: string, reader?: IReader): boolean;
	setEnabled(key: string, state: ContributionEnablementState, tx?: ITransaction): void;
	remove(key: string): void;
}

type EnablementMap = ReadonlyMap<string, boolean>;

function mapToStorage(value: EnablementMap): string {
	consoleObservableLogger.debug(`>>> Entering mapToStorage(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting mapToStorage(value=${value})`);
	return JSON.stringify([...value]);
}

function mapFromStorage(value: string): EnablementMap {
	consoleObservableLogger.debug(`>>> Entering mapFromStorage(value=${value})`);
	const parsed = JSON.parse(value);
	consoleObservableLogger.debug(`mapFromStorage(value=${value}): parsed → ${parsed}`);
	return new Map(Array.isArray(parsed) ? parsed : []);
}

/**
 * A reusable enablement model for string-keyed contributions. Uses
 * `observableMemento` to persist enable/disable state in both profile-scoped
 * and workspace-scoped storage.
 *
 * Resolution order: if a workspace-scoped entry exists for a key, it wins.
 * Otherwise, the profile-scoped entry is used. The default (absence of any
 * entry) is {@link ContributionEnablementState.EnabledProfile}.
 */
export class EnablementModel extends Disposable implements IEnablementModel {
	private readonly _profileState: ObservableMemento<EnablementMap>;
	private readonly _workspaceState: ObservableMemento<EnablementMap>;

	constructor(
		storageKey: string,
		@IStorageService storageService: IStorageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(storageKey=${storageKey},storageService=${storageService})`);

		const mapMemento = observableMemento<EnablementMap>({
			key: storageKey,
			defaultValue: new Map(),
			toStorage: mapToStorage,
			fromStorage: mapFromStorage,
		});

		this._profileState = this._register(
			mapMemento(StorageScope.PROFILE, StorageTarget.MACHINE, storageService)
		);

		this._workspaceState = this._register(
			mapMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE, storageService)
		);
	}

	readEnabled(key: string, reader?: IReader): ContributionEnablementState {
		consoleObservableLogger.debug(`>>> Entering readEnabled(key=${key},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting readEnabled(key=${key},reader=${reader})`);
		return this.readEnabledWithWorkspaceKey(key, key, reader);
	}

	readProfileEnabled(key: string, reader?: IReader): boolean {
		consoleObservableLogger.debug(`>>> Entering readProfileEnabled(key=${key},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting readProfileEnabled(key=${key},reader=${reader})`);
		return this._profileState.read(reader).get(key) ?? true;
	}

	readEnabledWithWorkspaceKey(profileKey: string, workspaceKey: string | undefined, reader?: IReader): ContributionEnablementState {
		const wsMap = this._workspaceState.read(reader);
		consoleObservableLogger.debug(`readEnabledWithWorkspaceKey(profileKey=${profileKey},workspaceKey=${workspaceKey},reader=${reader}): wsMap → ${wsMap}`);
		if (workspaceKey !== undefined && wsMap.has(workspaceKey)) {
			consoleObservableLogger.debug(`>>> Entering readEnabledWithWorkspaceKey(profileKey=${profileKey},workspaceKey=${workspaceKey},reader=${reader})`);
			return wsMap.get(workspaceKey)!
				? ContributionEnablementState.EnabledWorkspace
				: ContributionEnablementState.DisabledWorkspace;
		}

		const profileMap = this._profileState.read(reader);
		if (profileMap.has(profileKey)) {
			return profileMap.get(profileKey)!
				? ContributionEnablementState.EnabledProfile
				: ContributionEnablementState.DisabledProfile;
		}

		consoleObservableLogger.debug(`readEnabledWithWorkspaceKey(profileKey=${profileKey},workspaceKey=${workspaceKey},reader=${reader}): profileMap → ${profileMap}`);
		return ContributionEnablementState.EnabledProfile;
	}

	setEnabled(key: string, state: ContributionEnablementState, tx?: ITransaction): void {
		consoleObservableLogger.debug(`>>> Entering setEnabled(key=${key},state=${state},tx=${tx})`);
		this.setEnabledWithWorkspaceKey(key, key, state, tx);
		consoleObservableLogger.debug(`<<< Exiting setEnabled(key=${key},state=${state},tx=${tx})`);
	}

	setEnabledWithWorkspaceKey(profileKey: string, workspaceKey: string | undefined, state: ContributionEnablementState, tx?: ITransaction): void {
		switch (state) {
			case ContributionEnablementState.EnabledProfile: {
				// Enabled-profile is the default: remove key from profile state,
				// and also remove any workspace override.
				this._deleteFromMap(this._profileState, profileKey, tx);
				if (workspaceKey !== undefined) {
					this._deleteFromMap(this._workspaceState, workspaceKey, tx);
				}
				break;
			}
			case ContributionEnablementState.DisabledProfile: {
				// Store disabled in profile, remove workspace override.
				this._setInMap(this._profileState, profileKey, false, tx);
				if (workspaceKey !== undefined) {
					this._deleteFromMap(this._workspaceState, workspaceKey, tx);
				}
				break;
			}
			case ContributionEnablementState.EnabledWorkspace: {
				// Workspace override: always store explicitly.
				if (workspaceKey === undefined) {
					throw new Error('Cannot enable a contribution for a workspace without a workspace key.');
				}
				this._setInMap(this._workspaceState, workspaceKey, true, tx);
				break;
			}
			case ContributionEnablementState.DisabledWorkspace: {
				// Workspace override: always store explicitly.
				if (workspaceKey === undefined) {
					throw new Error('Cannot disable a contribution for a workspace without a workspace key.');
				}
				this._setInMap(this._workspaceState, workspaceKey, false, tx);
				break;
			consoleObservableLogger.debug(`<<< Exiting setEnabledWithWorkspaceKey(profileKey=${profileKey},workspaceKey=${workspaceKey},state=${state},tx=${tx})`);
			}
		}

	}

	remove(key: string): void {
		consoleObservableLogger.debug(`>>> Entering remove(key=${key})`);
		this._deleteFromMap(this._profileState, key);
		this._deleteFromMap(this._workspaceState, key);
		consoleObservableLogger.debug(`<<< Exiting remove(key=${key})`);
	}

	private _setInMap(memento: ObservableMemento<EnablementMap>, key: string, value: boolean, tx?: ITransaction): void {
		const current = memento.get();
		consoleObservableLogger.debug(`_setInMap(memento=${memento},key=${key},value=${value},tx=${tx}): current → ${current}`);
		if (current.get(key) === value) {
			consoleObservableLogger.debug(`>>> Entering _setInMap(memento=${memento},key=${key},value=${value},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting _setInMap(memento=${memento},key=${key},value=${value},tx=${tx})`);
			return;
		}
		const next = new Map(current);
		consoleObservableLogger.debug(`_setInMap(memento=${memento},key=${key},value=${value},tx=${tx}): next → ${next}`);
		next.set(key, value);
		memento.set(next, tx);
	}

	private _deleteFromMap(memento: ObservableMemento<EnablementMap>, key: string, tx?: ITransaction): void {
		const current = memento.get();
		consoleObservableLogger.debug(`_deleteFromMap(memento=${memento},key=${key},tx=${tx}): current → ${current}`);
		if (!current.has(key)) {
			consoleObservableLogger.debug(`>>> Entering _deleteFromMap(memento=${memento},key=${key},tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting _deleteFromMap(memento=${memento},key=${key},tx=${tx})`);
			return;
		}
		const next = new Map(current);
		consoleObservableLogger.debug(`_deleteFromMap(memento=${memento},key=${key},tx=${tx}): next → ${next}`);
		next.delete(key);
		memento.set(next, tx);
	}
}

export class CollisionEnablementModel implements IEnablementModel {

	constructor(
		private readonly _base: IEnablementModel,
		private readonly _collisionGroups: IObservable<ReadonlyMap<string, readonly string[]>>,
	) { }

	readEnabled(key: string, reader?: IReader): ContributionEnablementState {
		const baseState = this._base.readEnabled(key, reader);

		if (!isContributionEnabled(baseState)) {
			return baseState;
		}

		const group = this._collisionGroups.read(reader).get(key);
		if (!group) {
			return baseState;
		}

		for (const otherId of group) {
			if (otherId === key) {
				return baseState;
			}
			if (isContributionEnabled(this._base.readEnabled(otherId, reader))) {
				return ContributionEnablementState.DisabledProfile;
			}
		}
		return baseState;
	}

	readProfileEnabled(key: string, reader?: IReader): boolean {
		return this._base.readProfileEnabled(key, reader);
	}

	setEnabled(key: string, state: ContributionEnablementState, tx?: ITransaction): void {
		const isEnabling = state === ContributionEnablementState.EnabledProfile || state === ContributionEnablementState.EnabledWorkspace;
		const group = isEnabling ? this._collisionGroups.get().get(key) : undefined;
		consoleObservableLogger.debug(`setEnabled(key=${key},state=${state},tx=${tx}): group → ${group}`);

		if (!group) {
			this._base.setEnabled(key, state, tx);
			return;
		}

		const updateGroup = (innerTx: ITransaction) => {
			consoleObservableLogger.debug(`>>> Entering updateGroup(innerTx=${innerTx})`);
			this._base.setEnabled(key, state, innerTx);
			for (const otherId of group) {
				if (otherId !== key) {
					this._base.setEnabled(otherId, ContributionEnablementState.DisabledWorkspace, innerTx);
					consoleObservableLogger.debug(`<<< Exiting updateGroup(innerTx=${innerTx})`);
				}
			}
		};

		if (tx) {
			updateGroup(tx);
		} else {
			transaction(innerTx => updateGroup(innerTx));
		}
	}

	remove(key: string): void {
		this._base.remove(key);
	}
}
