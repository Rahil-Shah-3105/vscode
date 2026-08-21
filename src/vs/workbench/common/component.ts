consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Memento } from './memento.js';
import { IThemeService, Themable } from '../../platform/theme/common/themeService.js';
import { IStorageService, IStorageValueChangeEvent, StorageScope, StorageTarget } from '../../platform/storage/common/storage.js';
import { DisposableStore } from '../../base/common/lifecycle.js';
import { Event } from '../../base/common/event.js';

export class Component<MementoType extends object = object> extends Themable {

	private readonly memento: Memento<MementoType>;

	constructor(
		private readonly id: string,
		themeService: IThemeService,
		storageService: IStorageService
	) {
		super(themeService);

		this.memento = new Memento(this.id, storageService);

		this._register(storageService.onWillSaveState(() => {

			// Ask the component to persist state into the memento
			this.saveState();

			// Then save the memento into storage
			this.memento.saveMemento();
		}));
	}

	getId(): string {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return this.id;
	}

	protected getMemento(scope: StorageScope, target: StorageTarget): Partial<MementoType> {
		consoleObservableLogger.debug(`>>> Entering getMemento(scope=${scope},target=${target})`);
		consoleObservableLogger.debug(`<<< Exiting getMemento(scope=${scope},target=${target})`);
		return this.memento.getMemento(scope, target);
	}

	protected reloadMemento(scope: StorageScope): void {
		consoleObservableLogger.debug(`>>> Entering reloadMemento(scope=${scope})`);
		this.memento.reloadMemento(scope);
		consoleObservableLogger.debug(`<<< Exiting reloadMemento(scope=${scope})`);
	}

	protected onDidChangeMementoValue(scope: StorageScope, disposables: DisposableStore): Event<IStorageValueChangeEvent> {
		consoleObservableLogger.debug(`>>> Entering onDidChangeMementoValue(scope=${scope},disposables=${disposables})`);
		consoleObservableLogger.debug(`<<< Exiting onDidChangeMementoValue(scope=${scope},disposables=${disposables})`);
		return this.memento.onDidChangeValue(scope, disposables);
	}

	protected saveState(): void {
		consoleObservableLogger.debug('>>> Entering saveState()');
		// Subclasses to implement for storing state
		consoleObservableLogger.debug('<<< Exiting saveState()');
	}
}
