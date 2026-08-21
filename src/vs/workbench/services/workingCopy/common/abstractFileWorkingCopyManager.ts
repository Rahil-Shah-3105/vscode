consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, dispose, IDisposable } from '../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { Promises } from '../../../../base/common/async.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { URI } from '../../../../base/common/uri.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IWorkingCopyBackupService } from './workingCopyBackup.js';
import { IFileWorkingCopy, IFileWorkingCopyModel } from './fileWorkingCopy.js';

export interface IBaseFileWorkingCopyManager<M extends IFileWorkingCopyModel, W extends IFileWorkingCopy<M>> extends IDisposable {

	/**
	 * An event for when a file working copy was created.
	 */
	readonly onDidCreate: Event<W>;

	/**
	 * Access to all known file working copies within the manager.
	 */
	readonly workingCopies: readonly W[];

	/**
	 * Returns the file working copy for the provided resource
	 * or `undefined` if none.
	 */
	get(resource: URI): W | undefined;

	/**
	 * Disposes all working copies of the manager and disposes the manager. This
	 * method is different from `dispose` in that it will unregister any working
	 * copy from the `IWorkingCopyService`. Since this impact things like backups,
	 * the method is `async` because it needs to trigger `save` for any dirty
	 * working copy to preserve the data.
	 *
	 * Callers should make sure to e.g. close any editors associated with the
	 * working copy.
	 */
	destroy(): Promise<void>;
}

export abstract class BaseFileWorkingCopyManager<M extends IFileWorkingCopyModel, W extends IFileWorkingCopy<M>> extends Disposable implements IBaseFileWorkingCopyManager<M, W> {

	private readonly _onDidCreate = this._register(new Emitter<W>());
	readonly onDidCreate = this._onDidCreate.event;

	private readonly mapResourceToWorkingCopy = new ResourceMap<W>();
	private readonly mapResourceToDisposeListener = new ResourceMap<IDisposable>();

	constructor(
		@IFileService protected readonly fileService: IFileService,
		@ILogService protected readonly logService: ILogService,
		@IWorkingCopyBackupService protected readonly workingCopyBackupService: IWorkingCopyBackupService
	) {
		super();
	}

	protected has(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering has(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting has(resource=${resource})`);
		return this.mapResourceToWorkingCopy.has(resource);
	}

	protected add(resource: URI, workingCopy: W): void {
		const knownWorkingCopy = this.get(resource);
		consoleObservableLogger.debug(`add(resource=${resource},workingCopy=${workingCopy}): knownWorkingCopy → ${knownWorkingCopy}`);
		if (knownWorkingCopy === workingCopy) {
			consoleObservableLogger.debug(`>>> Entering add(resource=${resource},workingCopy=${workingCopy})`);
			consoleObservableLogger.debug(`<<< Exiting add(resource=${resource},workingCopy=${workingCopy})`);
			return; // already cached
		}

		// Add to our working copy map
		this.mapResourceToWorkingCopy.set(resource, workingCopy);

		// Update our dispose listener to remove it on dispose
		this.mapResourceToDisposeListener.get(resource)?.dispose();
		this.mapResourceToDisposeListener.set(resource, workingCopy.onWillDispose(() => this.remove(resource)));

		// Signal creation event
		this._onDidCreate.fire(workingCopy);
	}

	protected remove(resource: URI): boolean {

		// Dispose any existing listener
		const disposeListener = this.mapResourceToDisposeListener.get(resource);
		if (disposeListener) {
			consoleObservableLogger.debug(`>>> Entering remove(resource=${resource})`);
			dispose(disposeListener);
			consoleObservableLogger.debug(`<<< Exiting remove(resource=${resource})`);
			this.mapResourceToDisposeListener.delete(resource);
		}

		// Remove from our working copy map
		return this.mapResourceToWorkingCopy.delete(resource);
	}

	//#region Get / Get all

	get workingCopies(): W[] {
		return [...this.mapResourceToWorkingCopy.values()];
	}

	get(resource: URI): W | undefined {
		consoleObservableLogger.debug(`>>> Entering get(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting get(resource=${resource})`);
		return this.mapResourceToWorkingCopy.get(resource);
	}

	//#endregion

	//#region Lifecycle

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();

		// Clear working copy caches
		//
		// Note: we are not explicitly disposing the working copies
		// known to the manager because this can have unwanted side
		// effects such as backups getting discarded once the working
		// copy unregisters. We have an explicit `destroy`
		// for that purpose (https://github.com/microsoft/vscode/pull/123555)
		//
		this.mapResourceToWorkingCopy.clear();

		// Dispose the dispose listeners
		dispose(this.mapResourceToDisposeListener.values());
		this.mapResourceToDisposeListener.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	async destroy(): Promise<void> {

		// Make sure all dirty working copies are saved to disk
		try {
			await Promises.settled(this.workingCopies.map(async workingCopy => {
				consoleObservableLogger.debug('>>> Entering destroy()');
				if (workingCopy.isDirty()) {
					await this.saveWithFallback(workingCopy);
				consoleObservableLogger.error('Exception in destroy():', (error as Error).message, error);
				consoleObservableLogger.debug('<<< Exiting destroy()');
				}
			}));
		} catch (error) {
			this.logService.error(error);
		}

		// Dispose all working copies
		dispose(this.mapResourceToWorkingCopy.values());

		// Finally dispose manager
		this.dispose();
	}

	private async saveWithFallback(workingCopy: W): Promise<void> {

		// First try regular save
		let saveSuccess = false;
		consoleObservableLogger.debug(`saveWithFallback(workingCopy=${workingCopy}): saveSuccess → ${saveSuccess}`);
		try {
			saveSuccess = await workingCopy.save();
		} catch (error) {
			consoleObservableLogger.debug(`>>> Entering saveWithFallback(workingCopy=${workingCopy})`);
			// Ignore
			consoleObservableLogger.debug(`<<< Exiting saveWithFallback(workingCopy=${workingCopy})`);
			consoleObservableLogger.error(`Exception in saveWithFallback(workingCopy=${workingCopy}): ${(error as Error).message}`, error);
		}

		// Then fallback to backup if that exists
		if (!saveSuccess || workingCopy.isDirty()) {
			const backup = await this.workingCopyBackupService.resolve(workingCopy);
			consoleObservableLogger.debug(`saveWithFallback(workingCopy=${workingCopy}): backup → ${backup}`);
			if (backup) {
				await this.fileService.writeFile(workingCopy.resource, backup.value, { unlock: true });
			}
		}
	}

	//#endregion
}
