consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { URI } from '../../../../base/common/uri.js';
import { isMacintosh } from '../../../../base/common/platform.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { INativeHostService } from '../../../../platform/native/common/native.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { ILogService } from '../../../../platform/log/common/log.js';

export class NativeClipboardService implements IClipboardService {

	private static readonly FILE_FORMAT = 'code/file-list'; // Clipboard format for files

	declare readonly _serviceBrand: undefined;

	constructor(
		@INativeHostService private readonly nativeHostService: INativeHostService,
		@ILogService private readonly logService: ILogService
	) { }

	async triggerPaste(targetWindowId: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering triggerPaste(targetWindowId=${targetWindowId})`);
		this.logService.trace('NativeClipboardService#triggerPaste called');
		consoleObservableLogger.debug(`<<< Exiting triggerPaste(targetWindowId=${targetWindowId})`);
		return this.nativeHostService.triggerPaste({ targetWindowId });
	}

	async readImage(): Promise<Uint8Array> {
		consoleObservableLogger.debug('>>> Entering readImage()');
		consoleObservableLogger.debug('<<< Exiting readImage()');
		return this.nativeHostService.readImage();
	}

	async writeText(text: string, type?: 'selection' | 'clipboard'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeText(text=${text},type=${type})`);
		this.logService.trace('NativeClipboardService#writeText called with type:', type, ' with text.length:', text.length);
		consoleObservableLogger.debug(`<<< Exiting writeText(text=${text},type=${type})`);
		return this.nativeHostService.writeClipboardText(text, type);
	}

	async readText(type?: 'selection' | 'clipboard'): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering readText(type=${type})`);
		this.logService.trace('NativeClipboardService#readText called with type:', type);
		consoleObservableLogger.debug(`<<< Exiting readText(type=${type})`);
		return this.nativeHostService.readClipboardText(type);
	}

	async readFindText(): Promise<string> {
		if (isMacintosh) {
			consoleObservableLogger.debug('>>> Entering readFindText()');
		consoleObservableLogger.debug('<<< Exiting readFindText()');
			return this.nativeHostService.readClipboardFindText();
		}

		return '';
	}

	async writeFindText(text: string): Promise<void> {
		if (isMacintosh) {
			consoleObservableLogger.debug(`>>> Entering writeFindText(text=${text})`);
			consoleObservableLogger.debug(`<<< Exiting writeFindText(text=${text})`);
			return this.nativeHostService.writeClipboardFindText(text);
		}
	}

	async writeResources(resources: URI[]): Promise<void> {
		if (resources.length) {
			consoleObservableLogger.debug(`>>> Entering writeResources(resources=${resources})`);
			consoleObservableLogger.debug(`<<< Exiting writeResources(resources=${resources})`);
			return this.nativeHostService.writeClipboardBuffer(NativeClipboardService.FILE_FORMAT, this.resourcesToBuffer(resources));
		}
	}

	async readResources(): Promise<URI[]> {
		consoleObservableLogger.debug('>>> Entering readResources()');
		consoleObservableLogger.debug('<<< Exiting readResources()');
		return this.bufferToResources(await this.nativeHostService.readClipboardBuffer(NativeClipboardService.FILE_FORMAT));
	}

	async hasResources(): Promise<boolean> {
		consoleObservableLogger.debug('>>> Entering hasResources()');
		consoleObservableLogger.debug('<<< Exiting hasResources()');
		return this.nativeHostService.hasClipboard(NativeClipboardService.FILE_FORMAT);
	}

	private resourcesToBuffer(resources: URI[]): VSBuffer {
		consoleObservableLogger.debug(`>>> Entering resourcesToBuffer(resources=${resources})`);
		consoleObservableLogger.debug(`<<< Exiting resourcesToBuffer(resources=${resources})`);
		return VSBuffer.fromString(resources.map(r => r.toString()).join('\n'));
	}

	private bufferToResources(buffer: VSBuffer): URI[] {
		if (!buffer) {
			consoleObservableLogger.debug(`>>> Entering bufferToResources(buffer=${buffer})`);
			consoleObservableLogger.debug(`<<< Exiting bufferToResources(buffer=${buffer})`);
			return [];
		}

		const bufferValue = buffer.toString();
		consoleObservableLogger.debug(`bufferToResources(buffer=${buffer}): bufferValue → ${bufferValue}`);
		if (!bufferValue) {
			return [];
		}

		try {
			return bufferValue.split('\n').map(f => URI.parse(f));
		} catch (error) {
			return []; // do not trust clipboard data
		}
	}
}

registerSingleton(IClipboardService, NativeClipboardService, InstantiationType.Delayed);
