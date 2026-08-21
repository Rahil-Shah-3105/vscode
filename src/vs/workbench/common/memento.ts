consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStorageService, IStorageValueChangeEvent, StorageScope, StorageTarget } from '../../platform/storage/common/storage.js';
import { isEmptyObject } from '../../base/common/types.js';
import { onUnexpectedError } from '../../base/common/errors.js';
import { DisposableStore } from '../../base/common/lifecycle.js';
import { Event } from '../../base/common/event.js';

export class Memento<T extends object> {

	private static readonly applicationMementos = new Map<string, ScopedMemento<unknown>>();
	private static readonly applicationSharedMementos = new Map<string, ScopedMemento<unknown>>();
	private static readonly profileMementos = new Map<string, ScopedMemento<unknown>>();
	private static readonly workspaceMementos = new Map<string, ScopedMemento<unknown>>();

	private static readonly COMMON_PREFIX = 'memento/';

	private readonly id: string;

	constructor(id: string, private storageService: IStorageService) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},IStorageService=${IStorageService})`);
		this.id = Memento.COMMON_PREFIX + id;
		consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},IStorageService=${IStorageService})`);
	}

	getMemento(scope: StorageScope, target: StorageTarget): Partial<T> {
		switch (scope) {
			case StorageScope.WORKSPACE: {
				let workspaceMemento = Memento.workspaceMementos.get(this.id);
				if (!workspaceMemento) {
					workspaceMemento = new ScopedMemento(this.id, scope, target, this.storageService);
					consoleObservableLogger.debug(`getMemento(scope=${scope},target=${target}): workspaceMemento → ${workspaceMemento}`);
					Memento.workspaceMementos.set(this.id, workspaceMemento);
				}

				return workspaceMemento.getMemento();
			}

			case StorageScope.PROFILE: {
				let profileMemento = Memento.profileMementos.get(this.id);
				if (!profileMemento) {
					profileMemento = new ScopedMemento(this.id, scope, target, this.storageService);
					consoleObservableLogger.debug(`getMemento(scope=${scope},target=${target}): profileMemento → ${profileMemento}`);
					Memento.profileMementos.set(this.id, profileMemento);
				}

				return profileMemento.getMemento();
			}

			case StorageScope.APPLICATION: {
				let applicationMemento = Memento.applicationMementos.get(this.id);
				if (!applicationMemento) {
					applicationMemento = new ScopedMemento(this.id, scope, target, this.storageService);
					consoleObservableLogger.debug(`getMemento(scope=${scope},target=${target}): applicationMemento → ${applicationMemento}`);
					Memento.applicationMementos.set(this.id, applicationMemento);
				}

				return applicationMemento.getMemento();
			}

			case StorageScope.APPLICATION_SHARED: {
				let applicationSharedMemento = Memento.applicationSharedMementos.get(this.id);
				if (!applicationSharedMemento) {
					applicationSharedMemento = new ScopedMemento(this.id, scope, target, this.storageService);
					consoleObservableLogger.debug(`getMemento(scope=${scope},target=${target}): applicationSharedMemento → ${applicationSharedMemento}`);
					Memento.applicationSharedMementos.set(this.id, applicationSharedMemento);
				}

				consoleObservableLogger.debug(`<<< Exiting getMemento(scope=${scope},target=${target})`);
				consoleObservableLogger.debug('<<< Exiting getMemento()');
				return applicationSharedMemento.getMemento();
			}
		}
	}

	onDidChangeValue(scope: StorageScope, disposables: DisposableStore): Event<IStorageValueChangeEvent> {
		consoleObservableLogger.debug(`>>> Entering onDidChangeValue(scope=${scope},disposables=${disposables})`);
		consoleObservableLogger.debug(`<<< Exiting onDidChangeValue(scope=${scope},disposables=${disposables})`);
		return this.storageService.onDidChangeValue(scope, this.id, disposables);
	}

	saveMemento(): void {
		consoleObservableLogger.debug('>>> Entering saveMemento()');
		Memento.workspaceMementos.get(this.id)?.save();
		Memento.profileMementos.get(this.id)?.save();
		Memento.applicationMementos.get(this.id)?.save();
		Memento.applicationSharedMementos.get(this.id)?.save();
		consoleObservableLogger.debug('<<< Exiting saveMemento()');
	}

	reloadMemento(scope: StorageScope): void {
		let memento: ScopedMemento<unknown> | undefined;
		switch (scope) {
			case StorageScope.APPLICATION_SHARED:
				memento = Memento.applicationSharedMementos.get(this.id);
				break;
			case StorageScope.APPLICATION:
				memento = Memento.applicationMementos.get(this.id);
				break;
			case StorageScope.PROFILE:
				memento = Memento.profileMementos.get(this.id);
				break;
			case StorageScope.WORKSPACE:
				memento = Memento.workspaceMementos.get(this.id);
			consoleObservableLogger.debug(`<<< Exiting reloadMemento(scope=${scope})`);
				break;
		}

		memento?.reload();
	}

	static clear(scope: StorageScope): void {
		switch (scope) {
			case StorageScope.WORKSPACE:
				Memento.workspaceMementos.clear();
				break;
			case StorageScope.PROFILE:
				Memento.profileMementos.clear();
				break;
			case StorageScope.APPLICATION:
				Memento.applicationMementos.clear();
				break;
			case StorageScope.APPLICATION_SHARED:
				Memento.applicationSharedMementos.clear();
				consoleObservableLogger.debug(`<<< Exiting clear(scope=${scope})`);
				break;
		}
	}
}

class ScopedMemento<T> {

	private mementoObj: Partial<T>;

	constructor(private id: string, private scope: StorageScope, private target: StorageTarget, private storageService: IStorageService) {
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string},StorageScope=${StorageScope},StorageTarget=${StorageTarget},IStorageService=${IStorageService})`);
		this.mementoObj = this.doLoad();
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string},StorageScope=${StorageScope},StorageTarget=${StorageTarget},IStorageService=${IStorageService})`);
	}

	private doLoad(): Partial<T> {
		try {
			return this.storageService.getObject(this.id, this.scope, {});
		} catch (error) {
			consoleObservableLogger.debug('>>> Entering doLoad()'); const _start = Date.now();
			// Seeing reports from users unable to open editors
			consoleObservableLogger.error('Exception in doLoad():', (error as Error).message, error);
			// from memento parsing exceptions. Log the contents
			// to diagnose further
			// https://github.com/microsoft/vscode/issues/102251
			consoleObservableLogger.debug('<<< Exiting doLoad()');
			onUnexpectedError(`[memento]: failed to parse contents: ${error} (id: ${this.id}, scope: ${this.scope}, contents: ${this.storageService.get(this.id, this.scope)})`);
		}

		consoleObservableLogger.info(`doLoad(): API call took ${Date.now() - _start} ms`);
		return {};
	}

	getMemento(): Partial<T> {
		return this.mementoObj;
	}

	reload(): void {

		// Clear old
		for (const name of Object.getOwnPropertyNames(this.mementoObj)) {
			consoleObservableLogger.debug('>>> Entering reload()');
			consoleObservableLogger.debug('<<< Exiting reload()');
			delete this.mementoObj[name as keyof Partial<T>];
		}

		// Assign new
		Object.assign(this.mementoObj, this.doLoad());
	}

	save(): void {
		if (!isEmptyObject(this.mementoObj)) {
			consoleObservableLogger.debug('>>> Entering save()');
			consoleObservableLogger.debug('<<< Exiting save()');
			this.storageService.store(this.id, this.mementoObj, this.scope, this.target);
		} else {
			this.storageService.remove(this.id, this.scope);
		}
	}
}
