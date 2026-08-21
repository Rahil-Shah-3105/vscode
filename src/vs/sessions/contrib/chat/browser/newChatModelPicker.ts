consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const INewChatModelPickerService = createDecorator<INewChatModelPickerService>('newChatModelPickerService');

export interface INewChatModelPicker {
	readonly open: () => void;
	readonly switchToModel: (modelIdentifier: string) => boolean;
}

export interface INewChatModelPickerService {
	readonly _serviceBrand: undefined;
	registerModelPicker(modelPicker: INewChatModelPicker): IDisposable;
	openModelPicker(): void;
	switchToModel(modelIdentifier: string): boolean;
}

export class NewChatModelPickerService implements INewChatModelPickerService {
	declare readonly _serviceBrand: undefined;

	private readonly _modelPickers = new Set<INewChatModelPicker>();

	registerModelPicker(modelPicker: INewChatModelPicker): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerModelPicker(modelPicker=${modelPicker})`);
		this._modelPickers.add(modelPicker);
		consoleObservableLogger.debug(`<<< Exiting registerModelPicker(modelPicker=${modelPicker})`);
		return toDisposable(() => this._modelPickers.delete(modelPicker));
	}

	openModelPicker(): void {
		consoleObservableLogger.debug('>>> Entering openModelPicker()');
		this._getActiveModelPicker()?.open();
		consoleObservableLogger.debug('<<< Exiting openModelPicker()');
	}

	switchToModel(modelIdentifier: string): boolean {
		consoleObservableLogger.debug(`>>> Entering switchToModel(modelIdentifier=${modelIdentifier})`);
		consoleObservableLogger.debug(`<<< Exiting switchToModel(modelIdentifier=${modelIdentifier})`);
		return this._getActiveModelPicker()?.switchToModel(modelIdentifier) ?? false;
	}

	private _getActiveModelPicker(): INewChatModelPicker | undefined {
		let activeModelPicker: INewChatModelPicker | undefined;
		for (const modelPicker of this._modelPickers) {
			consoleObservableLogger.debug('>>> Entering _getActiveModelPicker()');
			consoleObservableLogger.debug('<<< Exiting _getActiveModelPicker()');
			activeModelPicker = modelPicker;
		}
		return activeModelPicker;
	}
}
