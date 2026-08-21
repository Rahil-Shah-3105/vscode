/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../base/common/event.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ExtHostNotebookRenderersShape, IMainContext, MainContext, MainThreadNotebookRenderersShape } from './extHost.protocol.js';
import { ExtHostNotebookController } from './extHostNotebook.js';
import { ExtHostNotebookEditor } from './extHostNotebookEditor.js';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();


export class ExtHostNotebookRenderers implements ExtHostNotebookRenderersShape {
	private readonly _rendererMessageEmitters = new Map<string /* rendererId */, Emitter<{ editor: vscode.NotebookEditor; message: unknown }>>();
	private readonly proxy: MainThreadNotebookRenderersShape;

	constructor(mainContext: IMainContext, private readonly _extHostNotebook: ExtHostNotebookController) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},ExtHostNotebookController=${ExtHostNotebookController})`);
		this.proxy = mainContext.getProxy(MainContext.MainThreadNotebookRenderers);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext},ExtHostNotebookController=${ExtHostNotebookController})`);
	}

	public $postRendererMessage(editorId: string, rendererId: string, message: unknown): void {
		consoleObservableLogger.debug(`>>> Entering $postRendererMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
		const editor = this._extHostNotebook.getEditorById(editorId);
		consoleObservableLogger.debug(`$postRendererMessage(editorId=${editorId},rendererId=${rendererId},message=${message}): editor → ${editor}`);
		this._rendererMessageEmitters.get(rendererId)?.fire({ editor: editor.apiEditor, message });
		consoleObservableLogger.debug(`<<< Exiting $postRendererMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
	}

	public createRendererMessaging(manifest: IExtensionDescription, rendererId: string): vscode.NotebookRendererMessaging {
		if (!manifest.contributes?.notebookRenderer?.some(r => r.id === rendererId)) {
			consoleObservableLogger.debug(`>>> Entering createRendererMessaging(manifest=${manifest},rendererId=${rendererId})`);
			consoleObservableLogger.debug(`<<< Exiting createRendererMessaging(manifest=${manifest},rendererId=${rendererId})`);
			throw new Error(`Extensions may only call createRendererMessaging() for renderers they contribute (got ${rendererId})`);
		}

		const messaging: vscode.NotebookRendererMessaging = {
			onDidReceiveMessage: (listener, thisArg, disposables) => {
				return this.getOrCreateEmitterFor(rendererId).event(listener, thisArg, disposables);
			},
			postMessage: (message, editorOrAlias) => {
				if (ExtHostNotebookEditor.apiEditorsToExtHost.has(message)) { // back compat for swapped args
					[message, editorOrAlias] = [editorOrAlias, message];
				}

				const extHostEditor = editorOrAlias && ExtHostNotebookEditor.apiEditorsToExtHost.get(editorOrAlias);
				consoleObservableLogger.debug(`createRendererMessaging(manifest=${manifest},rendererId=${rendererId}): extHostEditor → ${extHostEditor}`);
				return this.proxy.$postMessage(extHostEditor?.id, rendererId, message);
			},
		};

		return messaging;
	}

	private getOrCreateEmitterFor(rendererId: string) {
		consoleObservableLogger.debug(`>>> Entering getOrCreateEmitterFor(rendererId=${rendererId})`);
		let emitter = this._rendererMessageEmitters.get(rendererId);
		if (emitter) {
			consoleObservableLogger.debug(`getOrCreateEmitterFor(rendererId=${rendererId}): emitter → ${emitter}`);
			return emitter;
		}

		emitter = new Emitter({
			onDidRemoveLastListener: () => {
				emitter?.dispose();
				this._rendererMessageEmitters.delete(rendererId);
			}
		});

		this._rendererMessageEmitters.set(rendererId, emitter);

		consoleObservableLogger.debug(`<<< Exiting getOrCreateEmitterFor(rendererId=${rendererId})`);
		return emitter;
	}
}
