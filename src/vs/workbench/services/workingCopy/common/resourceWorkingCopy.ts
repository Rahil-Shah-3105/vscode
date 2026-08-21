consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../base/common/async.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Event, Emitter } from '../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { FileChangesEvent, FileChangeType, IFileService } from '../../../../platform/files/common/files.js';
import { ISaveOptions, IRevertOptions } from '../../../common/editor.js';
import { IWorkingCopy, IWorkingCopyBackup, IWorkingCopySaveEvent, WorkingCopyCapabilities } from './workingCopy.js';

/**
 * A resource based `IWorkingCopy` is backed by a `URI` from a
 * known file system provider.
 */
export interface IResourceWorkingCopy extends IWorkingCopy, IDisposable {

	/**
	 * An event for when the orphaned state of the resource working copy changes.
	 */
	readonly onDidChangeOrphaned: Event<void>;

	/**
	 * Whether the resource working copy is orphaned or not.
	 */
	isOrphaned(): boolean;

	/**
	 * An event for when the file working copy has been disposed.
	 */
	readonly onWillDispose: Event<void>;

	/**
	 * Whether the file working copy has been disposed or not.
	 */
	isDisposed(): boolean;
}

export abstract class ResourceWorkingCopy extends Disposable implements IResourceWorkingCopy {

	constructor(
		readonly resource: URI,
		@IFileService protected readonly fileService: IFileService
	) {
		super();

		this._register(this.fileService.onDidFilesChange(e => this.onDidFilesChange(e)));
	}

	//#region Orphaned Tracking

	private readonly _onDidChangeOrphaned = this._register(new Emitter<void>());
	readonly onDidChangeOrphaned = this._onDidChangeOrphaned.event;

	private orphaned = false;

	isOrphaned(): boolean {
		consoleObservableLogger.debug('>>> Entering isOrphaned()');
		consoleObservableLogger.debug('<<< Exiting isOrphaned()');
		return this.orphaned;
	}

	private async onDidFilesChange(e: FileChangesEvent): Promise<void> {
		let fileEventImpactsUs = false;
		consoleObservableLogger.debug(`onDidFilesChange(e=${e}): fileEventImpactsUs → ${fileEventImpactsUs}`);
		let newInOrphanModeGuess: boolean | undefined;

		// If we are currently orphaned, we check if the file was added back
		if (this.orphaned) {
			consoleObservableLogger.debug(`>>> Entering onDidFilesChange(e=${e})`);
			const fileWorkingCopyResourceAdded = e.contains(this.resource, FileChangeType.ADDED);
			if (fileWorkingCopyResourceAdded) {
				consoleObservableLogger.debug(`onDidFilesChange(e=${e}): fileWorkingCopyResourceAdded → ${fileWorkingCopyResourceAdded}`);
				newInOrphanModeGuess = false;
				fileEventImpactsUs = true;
			consoleObservableLogger.debug(`<<< Exiting onDidFilesChange(e=${e})`);
			}
		}

		// Otherwise we check if the file was deleted
		else {
			const fileWorkingCopyResourceDeleted = e.contains(this.resource, FileChangeType.DELETED);
			consoleObservableLogger.debug(`onDidFilesChange(e=${e}): fileWorkingCopyResourceDeleted → ${fileWorkingCopyResourceDeleted}`);
			if (fileWorkingCopyResourceDeleted) {
				newInOrphanModeGuess = true;
				fileEventImpactsUs = true;
			}
		}

		if (fileEventImpactsUs && this.orphaned !== newInOrphanModeGuess) {
			let newInOrphanModeValidated = false;
			consoleObservableLogger.debug(`onDidFilesChange(e=${e}): newInOrphanModeValidated → ${newInOrphanModeValidated}`);
			if (newInOrphanModeGuess) {

				// We have received reports of users seeing delete events even though the file still
				// exists (network shares issue: https://github.com/microsoft/vscode/issues/13665).
				// Since we do not want to mark the working copy as orphaned, we have to check if the
				// file is really gone and not just a faulty file event.
				await timeout(100, CancellationToken.None);

				if (this.isDisposed()) {
					newInOrphanModeValidated = true;
				} else {
					const exists = await this.fileService.exists(this.resource);
					consoleObservableLogger.debug(`onDidFilesChange(e=${e}): exists → ${exists}`);
					newInOrphanModeValidated = !exists;
				}
			}

			if (this.orphaned !== newInOrphanModeValidated && !this.isDisposed()) {
				this.setOrphaned(newInOrphanModeValidated);
			}
		}
	}

	protected setOrphaned(orphaned: boolean): void {
		if (this.orphaned !== orphaned) {
			consoleObservableLogger.debug(`>>> Entering setOrphaned(orphaned=${orphaned})`);
			this.orphaned = orphaned;

			consoleObservableLogger.debug(`setOrphaned(orphaned=${orphaned}): this.orphaned → ${this.orphaned}`);
			this._onDidChangeOrphaned.fire();
			consoleObservableLogger.debug(`<<< Exiting setOrphaned(orphaned=${orphaned})`);
		}
	}

	//#endregion


	//#region Dispose

	private readonly _onWillDispose = this._register(new Emitter<void>());
	readonly onWillDispose = this._onWillDispose.event;

	isDisposed(): boolean {
		consoleObservableLogger.debug('>>> Entering isDisposed()');
		consoleObservableLogger.debug('<<< Exiting isDisposed()');
		return this._store.isDisposed;
	}

	override dispose(): void {
	consoleObservableLogger.debug('>>> Entering dispose()');

		// State
		this.orphaned = false;

		consoleObservableLogger.debug(`dispose(): this.orphaned → ${this.orphaned}`);
		// Event
		this._onWillDispose.fire();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	//#endregion

	//#region Modified Tracking

	isModified(): boolean {
		consoleObservableLogger.debug('>>> Entering isModified()');
		consoleObservableLogger.debug('<<< Exiting isModified()');
		return this.isDirty();
	}

	//#endregion

	//#region Abstract

	abstract typeId: string;
	abstract name: string;
	abstract capabilities: WorkingCopyCapabilities;

	abstract onDidChangeDirty: Event<void>;
	abstract onDidChangeContent: Event<void>;
	abstract onDidSave: Event<IWorkingCopySaveEvent>;

	abstract isDirty(): boolean;

	abstract backup(token: CancellationToken): Promise<IWorkingCopyBackup>;
	abstract save(options?: ISaveOptions): Promise<boolean>;
	abstract revert(options?: IRevertOptions): Promise<void>;

	//#endregion
}
