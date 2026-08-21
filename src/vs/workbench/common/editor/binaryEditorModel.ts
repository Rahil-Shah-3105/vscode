consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorModel } from './editorModel.js';
import { URI } from '../../../base/common/uri.js';
import { IFileService } from '../../../platform/files/common/files.js';
import { Mimes } from '../../../base/common/mime.js';

/**
 * An editor model that just represents a resource that can be loaded.
 */
export class BinaryEditorModel extends EditorModel {

	private readonly mime = Mimes.binary;

	private size: number | undefined;
	private etag: string | undefined;

	constructor(
		readonly resource: URI,
		private readonly name: string,
		@IFileService private readonly fileService: IFileService
	) {
		super();
	}

	/**
	 * The name of the binary resource.
	 */
	getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return this.name;
	}

	/**
	 * The size of the binary resource if known.
	 */
	getSize(): number | undefined {
		consoleObservableLogger.debug('>>> Entering getSize()');
		consoleObservableLogger.debug('<<< Exiting getSize()');
		return this.size;
	}

	/**
	 * The mime of the binary resource if known.
	 */
	getMime(): string {
		consoleObservableLogger.debug('>>> Entering getMime()');
		consoleObservableLogger.debug('<<< Exiting getMime()');
		return this.mime;
	}

	/**
	 * The etag of the binary resource if known.
	 */
	getETag(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getETag()');
		consoleObservableLogger.debug('<<< Exiting getETag()');
		return this.etag;
	}

	override async resolve(): Promise<void> {

		// Make sure to resolve up to date stat for file resources
		if (this.fileService.hasProvider(this.resource)) {
			consoleObservableLogger.debug('>>> Entering resolve()');
			const stat = await this.fileService.stat(this.resource);
			this.etag = stat.etag;
			consoleObservableLogger.debug(`resolve(): stat → ${stat}`);
			if (typeof stat.size === 'number') {
				this.size = stat.size;
				consoleObservableLogger.debug(`resolve(): this.etag → ${this.etag}`);
			}
		}

		return super.resolve();
	}
}
