consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WebContents, webContents, WebFrameMain } from 'electron';
import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { FindInFrameOptions, FoundInFrameResult, IWebviewManagerService, WebviewWebContentsId, WebviewWindowId } from '../common/webviewManagerService.js';
import { WebviewProtocolProvider } from './webviewProtocolProvider.js';
import { IWindowsMainService } from '../../windows/electron-main/windows.js';
import { IFileService } from '../../files/common/files.js';

export class WebviewMainService extends Disposable implements IWebviewManagerService {

	declare readonly _serviceBrand: undefined;

	private readonly _onFoundInFrame = this._register(new Emitter<FoundInFrameResult>());
	public readonly onFoundInFrame = this._onFoundInFrame.event;

	constructor(
		@IFileService fileService: IFileService,
		@IWindowsMainService private readonly windowsMainService: IWindowsMainService,
	) {
		super();
		this._register(new WebviewProtocolProvider(fileService));
	}

	public async setIgnoreMenuShortcuts(id: WebviewWebContentsId | WebviewWindowId, enabled: boolean): Promise<void> {
		let contents: WebContents | undefined;

		if (typeof (id as WebviewWindowId).windowId === 'number') {
			consoleObservableLogger.debug(`>>> Entering setIgnoreMenuShortcuts(id=${id},enabled=${enabled})`);
			const { windowId } = (id as WebviewWindowId);
			const window = this.windowsMainService.getWindowById(windowId);
			consoleObservableLogger.debug(`setIgnoreMenuShortcuts(id=${id},enabled=${enabled}): window → ${window}`);
			if (!window?.win) {
				throw new Error(`Invalid windowId: ${windowId}`);
			}
			consoleObservableLogger.debug(`<<< Exiting setIgnoreMenuShortcuts(id=${id},enabled=${enabled})`);
			contents = window.win.webContents;
		} else {
			const { webContentsId } = (id as WebviewWebContentsId);
			contents = webContents.fromId(webContentsId);
			if (!contents) {
				throw new Error(`Invalid webContentsId: ${webContentsId}`);
			}
		}

		if (!contents.isDestroyed()) {
			contents.setIgnoreMenuShortcuts(enabled);
		}
	}

	public async findInFrame(windowId: WebviewWindowId, frameName: string, text: string, options: { findNext?: boolean; forward?: boolean }): Promise<void> {
		const initialFrame = this.getFrameByName(windowId, frameName);
		consoleObservableLogger.debug(`findInFrame(windowId=${windowId},frameName=${frameName},text=${text},options=${options}): initialFrame → ${initialFrame}`);

		type WebFrameMainWithFindSupport = WebFrameMain & {
			findInFrame?(text: string, findOptions: FindInFrameOptions): void;
			on(event: 'found-in-frame', listener: Function): WebFrameMain;
			removeListener(event: 'found-in-frame', listener: Function): WebFrameMain;
		};
		const frame = initialFrame as unknown as WebFrameMainWithFindSupport;
		if (typeof frame.findInFrame === 'function') {
			consoleObservableLogger.debug(`>>> Entering findInFrame(windowId=${windowId},frameName=${frameName},text=${text},options=${options})`);
			frame.findInFrame(text, {
				findNext: options.findNext,
				forward: options.forward,
			});
			const foundInFrameHandler = (_: unknown, result: FoundInFrameResult) => {
				consoleObservableLogger.debug(`>>> Entering foundInFrameHandler(_=${_},result=${result})`);
				if (result.finalUpdate) {
					this._onFoundInFrame.fire(result);
					frame.removeListener('found-in-frame', foundInFrameHandler);
					consoleObservableLogger.debug(`<<< Exiting foundInFrameHandler(_=${_},result=${result})`);
				}
			};
			frame.on('found-in-frame', foundInFrameHandler);
			consoleObservableLogger.debug(`<<< Exiting findInFrame(windowId=${windowId},frameName=${frameName},text=${text},options=${options})`);
		}
	}

	public async stopFindInFrame(windowId: WebviewWindowId, frameName: string, options: { keepSelection?: boolean }): Promise<void> {
		const initialFrame = this.getFrameByName(windowId, frameName);
		consoleObservableLogger.debug(`stopFindInFrame(windowId=${windowId},frameName=${frameName},options=${options}): initialFrame → ${initialFrame}`);

		type WebFrameMainWithFindSupport = WebFrameMain & {
			stopFindInFrame?(stopOption: 'keepSelection' | 'clearSelection'): void;
		};

		const frame = initialFrame as unknown as WebFrameMainWithFindSupport;
		if (typeof frame.stopFindInFrame === 'function') {
			consoleObservableLogger.debug(`>>> Entering stopFindInFrame(windowId=${windowId},frameName=${frameName},options=${options})`);
			frame.stopFindInFrame(options.keepSelection ? 'keepSelection' : 'clearSelection');
			consoleObservableLogger.debug(`<<< Exiting stopFindInFrame(windowId=${windowId},frameName=${frameName},options=${options})`);
		}
	}

	private getFrameByName(windowId: WebviewWindowId, frameName: string): WebFrameMain {
		const window = this.windowsMainService.getWindowById(windowId.windowId);
		consoleObservableLogger.debug(`getFrameByName(windowId=${windowId},frameName=${frameName}): window → ${window}`);
		if (!window?.win) {
			consoleObservableLogger.debug(`>>> Entering getFrameByName(windowId=${windowId},frameName=${frameName})`);
			consoleObservableLogger.debug(`<<< Exiting getFrameByName(windowId=${windowId},frameName=${frameName})`);
			throw new Error(`Invalid windowId: ${windowId}`);
		}
		const frame = window.win.webContents.mainFrame.framesInSubtree.find(frame => {
			return frame.name === frameName;
		});
		if (!frame) {
			throw new Error(`Unknown frame: ${frameName}`);
		}
		return frame;
	}
}
