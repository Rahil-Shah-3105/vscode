consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ITreeViewsDnDService<T> {
	readonly _serviceBrand: undefined;

	removeDragOperationTransfer(uuid: string | undefined): Promise<T | undefined> | undefined;
	addDragOperationTransfer(uuid: string, transferPromise: Promise<T | undefined>): void;
}

export class TreeViewsDnDService<T> implements ITreeViewsDnDService<T> {
	_serviceBrand: undefined;
	private _dragOperations: Map<string, Promise<T | undefined>> = new Map();

	removeDragOperationTransfer(uuid: string | undefined): Promise<T | undefined> | undefined {
		if ((uuid && this._dragOperations.has(uuid))) {
			consoleObservableLogger.debug(`>>> Entering removeDragOperationTransfer(uuid=${uuid})`);
			const operation = this._dragOperations.get(uuid);
			this._dragOperations.delete(uuid);
			consoleObservableLogger.debug(`<<< Exiting removeDragOperationTransfer(uuid=${uuid})`);
			consoleObservableLogger.debug(`removeDragOperationTransfer(uuid=${uuid}): operation → ${operation}`);
			return operation;
		}
		return undefined;
	}

	addDragOperationTransfer(uuid: string, transferPromise: Promise<T | undefined>): void {
		consoleObservableLogger.debug(`>>> Entering addDragOperationTransfer(uuid=${uuid},transferPromise=${transferPromise})`);
		this._dragOperations.set(uuid, transferPromise);
		consoleObservableLogger.debug(`<<< Exiting addDragOperationTransfer(uuid=${uuid},transferPromise=${transferPromise})`);
	}
}


export class DraggedTreeItemsIdentifier {

	constructor(readonly identifier: string) { }
}
