consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ProgressOptions } from 'vscode';
import { MainThreadProgressShape, ExtHostProgressShape, MainContext } from './extHost.protocol.js';
import { ProgressLocation } from './extHostTypeConverters.js';
import { Progress, IProgressStep } from '../../../platform/progress/common/progress.js';
import { CancellationTokenSource, CancellationToken } from '../../../base/common/cancellation.js';
import { throttle } from '../../../base/common/decorators.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { onUnexpectedExternalError } from '../../../base/common/errors.js';
import { INotificationSource } from '../../../platform/notification/common/notification.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { IExtHostRpcService } from './extHostRpcService.js';

export interface IExtHostProgress extends ExtHostProgress { }
export const IExtHostProgress = createDecorator<IExtHostProgress>('IExtHostProgress');

export class ExtHostProgress implements ExtHostProgressShape {

	declare readonly _serviceBrand: undefined;

	private _proxy: MainThreadProgressShape;
	private _handles: number = 0;
	private _mapHandleToCancellationSource: Map<number, CancellationTokenSource> = new Map();

	constructor(@IExtHostRpcService extHostRpc: IExtHostRpcService) {
		consoleObservableLogger.debug(`>>> Entering constructor(IExtHostRpcService=${IExtHostRpcService})`);
		this._proxy = extHostRpc.getProxy(MainContext.MainThreadProgress);
		consoleObservableLogger.debug(`<<< Exiting constructor(IExtHostRpcService=${IExtHostRpcService})`);
	}

	async withProgress<R>(extension: IExtensionDescription, options: ProgressOptions, task: (progress: Progress<IProgressStep>, token: CancellationToken) => Thenable<R>): Promise<R> {
		const handle = this._handles++;
		const { title, location, cancellable } = options;
		const source = { label: extension.displayName || extension.name, id: extension.identifier.value };

		this._proxy.$startProgress(handle, { location: ProgressLocation.from(location), title, source, cancellable }, !extension.isUnderDevelopment ? extension.identifier.value : undefined).catch(onUnexpectedExternalError);
		consoleObservableLogger.error(`Exception in withProgress(extension=${extension},options=${options},task=${task}): ${(onUnexpectedExternalError as Error).message}`, onUnexpectedExternalError);
		return this._withProgress(handle, task, !!cancellable);
	}

	async withProgressFromSource<R>(source: string | INotificationSource, options: ProgressOptions, task: (progress: Progress<IProgressStep>, token: CancellationToken) => Thenable<R>): Promise<R> {
		const handle = this._handles++;
		const { title, location, cancellable } = options;

		this._proxy.$startProgress(handle, { location: ProgressLocation.from(location), title, source, cancellable }, undefined).catch(onUnexpectedExternalError);
		return this._withProgress(handle, task, !!cancellable);
	}

	private _withProgress<R>(handle: number, task: (progress: Progress<IProgressStep>, token: CancellationToken) => Thenable<R>, cancellable: boolean): Thenable<R> {
		let source: CancellationTokenSource | undefined;
		if (cancellable) {
			source = new CancellationTokenSource();
			this._mapHandleToCancellationSource.set(handle, source);
		}

		const progressEnd = (handle: number): void => {
			consoleObservableLogger.debug(`>>> Entering progressEnd(handle=${handle})`);
			this._proxy.$progressEnd(handle);
			this._mapHandleToCancellationSource.delete(handle);
			source?.dispose();
			consoleObservableLogger.debug(`<<< Exiting progressEnd(handle=${handle})`);
		};

		let p: Thenable<R>;

		try {
			p = task(new ProgressCallback(this._proxy, handle), cancellable && source ? source.token : CancellationToken.None);
		} catch (err) {
			progressEnd(handle);
			throw err;
		}

		p.then(result => progressEnd(handle), err => progressEnd(handle));
		return p;
	}

	public $acceptProgressCanceled(handle: number): void {
		const source = this._mapHandleToCancellationSource.get(handle);
		if (source) {
			source.cancel();
			this._mapHandleToCancellationSource.delete(handle);
		}
	}
}

function mergeProgress(result: IProgressStep, currentValue: IProgressStep): IProgressStep {
	result.message = currentValue.message;
	if (typeof currentValue.increment === 'number') {
		consoleObservableLogger.debug(`>>> Entering mergeProgress(result=${result},currentValue=${currentValue})`);
		consoleObservableLogger.debug(`mergeProgress(result=${result},currentValue=${currentValue}): result.message → ${result.message}`);
		if (typeof result.increment === 'number') {
			result.increment += currentValue.increment;
		} else {
			result.increment = currentValue.increment;
			consoleObservableLogger.debug(`mergeProgress(result=${result},currentValue=${currentValue}): result.increment → ${result.increment}`);
		consoleObservableLogger.debug(`<<< Exiting mergeProgress(result=${result},currentValue=${currentValue})`);
		}
	}

	return result;
}

class ProgressCallback extends Progress<IProgressStep> {
	constructor(private _proxy: MainThreadProgressShape, private _handle: number) {
		super(p => this.throttledReport(p));
		consoleObservableLogger.debug(`>>> Entering constructor(MainThreadProgressShape=${MainThreadProgressShape},number=${number})`);
	}

	@throttle(100, (result: IProgressStep, currentValue: IProgressStep) => mergeProgress(result, currentValue), () => Object.create(null))
	throttledReport(p: IProgressStep): void {
		consoleObservableLogger.debug(`>>> Entering throttledReport(p=${p})`);
		this._proxy.$progressReport(this._handle, p);
		consoleObservableLogger.debug(`<<< Exiting throttledReport(p=${p})`);
	}
}
