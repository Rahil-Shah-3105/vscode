consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HistoryNavigator2 } from '../../../../base/common/history.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const IInteractiveHistoryService = createDecorator<IInteractiveHistoryService>('IInteractiveHistoryService');

export interface IInteractiveHistoryService {
	readonly _serviceBrand: undefined;

	matchesCurrent(uri: URI, value: string): boolean;
	addToHistory(uri: URI, value: string): void;
	getPreviousValue(uri: URI): string | null;
	getNextValue(uri: URI): string | null;
	replaceLast(uri: URI, value: string): void;
	clearHistory(uri: URI): void;
	has(uri: URI): boolean;
}

export class InteractiveHistoryService extends Disposable implements IInteractiveHistoryService {
	declare readonly _serviceBrand: undefined;
	_history: ResourceMap<HistoryNavigator2<string>>;

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');

		this._history = new ResourceMap<HistoryNavigator2<string>>();
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	matchesCurrent(uri: URI, value: string): boolean {
		const history = this._history.get(uri);
		if (!history) {
			consoleObservableLogger.debug(`>>> Entering matchesCurrent(uri=${uri},value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting matchesCurrent(uri=${uri},value=${value})`);
			return false;
		}

		return history.current() === value;
	}

	addToHistory(uri: URI, value: string): void {
		const history = this._history.get(uri);
		consoleObservableLogger.debug(`addToHistory(uri=${uri},value=${value}): history → ${history}`);
		if (!history) {
			consoleObservableLogger.debug(`>>> Entering addToHistory(uri=${uri},value=${value})`);
			this._history.set(uri, new HistoryNavigator2<string>([value], 50));
			consoleObservableLogger.debug(`<<< Exiting addToHistory(uri=${uri},value=${value})`);
			return;
		}

		history.resetCursor();
		history.add(value);
	}

	getPreviousValue(uri: URI): string | null {
		consoleObservableLogger.debug(`>>> Entering getPreviousValue(uri=${uri})`);
		const history = this._history.get(uri);
		consoleObservableLogger.debug(`getPreviousValue(uri=${uri}): history → ${history}`);
		consoleObservableLogger.debug(`<<< Exiting getPreviousValue(uri=${uri})`);
		return history?.previous() ?? null;
	}

	getNextValue(uri: URI): string | null {
		consoleObservableLogger.debug(`>>> Entering getNextValue(uri=${uri})`);
		const history = this._history.get(uri);
		consoleObservableLogger.debug(`getNextValue(uri=${uri}): history → ${history}`);

		consoleObservableLogger.debug(`<<< Exiting getNextValue(uri=${uri})`);
		return history?.next() ?? null;
	}

	replaceLast(uri: URI, value: string) {
		consoleObservableLogger.debug(`>>> Entering replaceLast(uri=${uri},value=${value})`);
		const history = this._history.get(uri);
		if (!history) {
			consoleObservableLogger.debug(`replaceLast(uri=${uri},value=${value}): history → ${history}`);
			this._history.set(uri, new HistoryNavigator2<string>([value], 50));
			return;
		} else {
			history.replaceLast(value);
			history.resetCursor();
		}
		consoleObservableLogger.debug(`<<< Exiting replaceLast(uri=${uri},value=${value})`);
	}

	clearHistory(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering clearHistory(uri=${uri})`);
		this._history.delete(uri);
		consoleObservableLogger.debug(`<<< Exiting clearHistory(uri=${uri})`);
	}

	has(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering has(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting has(uri=${uri})`);
		return this._history.has(uri) ? true : false;
	}

}
