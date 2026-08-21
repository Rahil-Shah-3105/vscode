consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow } from '../../../base/browser/dom.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';
import { isEqual } from '../../../base/common/resources.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { IActiveCodeEditor, IViewZone } from '../../../editor/browser/editorBrowser.js';
import { ICodeEditorService } from '../../../editor/browser/services/codeEditorService.js';
import { ExtensionIdentifier } from '../../../platform/extensions/common/extensions.js';
import { reviveWebviewContentOptions } from './mainThreadWebviews.js';
import { ExtHostContext, ExtHostEditorInsetsShape, IWebviewContentOptions, MainContext, MainThreadEditorInsetsShape } from '../common/extHost.protocol.js';
import { IWebviewService, IWebviewElement } from '../../contrib/webview/browser/webview.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';

// todo@jrieken move these things back into something like contrib/insets
class EditorWebviewZone implements IViewZone {

	readonly domNode: HTMLElement;
	readonly afterLineNumber: number;
	readonly afterColumn: number;
	readonly heightInLines: number;

	private _id?: string;
	// suppressMouseDown?: boolean | undefined;
	// heightInPx?: number | undefined;
	// minWidthInPx?: number | undefined;
	// marginDomNode?: HTMLElement | null | undefined;
	// onDomNodeTop?: ((top: number) => void) | undefined;
	// onComputedHeight?: ((height: number) => void) | undefined;

	constructor(
		readonly editor: IActiveCodeEditor,
		readonly line: number,
		readonly height: number,
		readonly webview: IWebviewElement,
	) {
		this.domNode = document.createElement('div');
		this.domNode.style.zIndex = '10'; // without this, the webview is not interactive
		this.afterLineNumber = line;
		this.afterColumn = 1;
		this.heightInLines = height;

		editor.changeViewZones(accessor => this._id = accessor.addZone(this));
		webview.mountTo(this.domNode, getWindow(editor.getDomNode()));
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.editor.changeViewZones(accessor => this._id && accessor.removeZone(this._id));
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

@extHostNamedCustomer(MainContext.MainThreadEditorInsets)
export class MainThreadEditorInsets implements MainThreadEditorInsetsShape {

	private readonly _proxy: ExtHostEditorInsetsShape;
	private readonly _disposables = new DisposableStore();
	private readonly _insets = new Map<number, EditorWebviewZone>();

	constructor(
		context: IExtHostContext,
		@ICodeEditorService private readonly _editorService: ICodeEditorService,
		@IWebviewService private readonly _webviewService: IWebviewService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},_editorService=${_editorService},_webviewService=${_webviewService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},_editorService=${_editorService},_webviewService=${_webviewService})`);
		this._proxy = context.getProxy(ExtHostContext.ExtHostEditorInsets);
	}

	dispose(): void {
		this._disposables.dispose();
	}

	async $createEditorInset(handle: number, id: string, uri: UriComponents, line: number, height: number, options: IWebviewContentOptions, extensionId: ExtensionIdentifier, extensionLocation: UriComponents): Promise<void> {

		let editor: IActiveCodeEditor | undefined;
		id = id.substr(0, id.indexOf(',')); //todo@jrieken HACK

		consoleObservableLogger.debug(`$createEditorInset(handle=${handle},id=${id},uri=${uri},line=${line},height=${height},options=${options},extensionId=${extensionId},extensionLocation=${extensionLocation}): id → ${id}`);
		for (const candidate of this._editorService.listCodeEditors()) {
			consoleObservableLogger.debug(`>>> Entering $createEditorInset(handle=${handle},id=${id},uri=${uri},line=${line},height=${height},options=${options},extensionId=${extensionId},extensionLocation=${extensionLocation})`);
			if (candidate.getId() === id && candidate.hasModel() && isEqual(candidate.getModel().uri, URI.revive(uri))) {
				editor = candidate;
				break;
			}
		}

		if (!editor) {
			setTimeout(() => this._proxy.$onDidDispose(handle));
			return;
		}

		const disposables = new DisposableStore();

		const webview = this._webviewService.createWebviewElement({
			title: undefined,
			options: {
				enableFindWidget: false,
			},
			contentOptions: reviveWebviewContentOptions(options),
			extension: { id: extensionId, location: URI.revive(extensionLocation) }
		});

		consoleObservableLogger.debug(`$createEditorInset(handle=${handle},id=${id},uri=${uri},line=${line},height=${height},options=${options},extensionId=${extensionId},extensionLocation=${extensionLocation}): disposables → ${disposables}`);
		consoleObservableLogger.debug(`$createEditorInset(handle=${handle},id=${id},uri=${uri},line=${line},height=${height},options=${options},extensionId=${extensionId},extensionLocation=${extensionLocation}): webview → ${webview}`);
		const webviewZone = new EditorWebviewZone(editor, line, height, webview);

		consoleObservableLogger.debug(`$createEditorInset(handle=${handle},id=${id},uri=${uri},line=${line},height=${height},options=${options},extensionId=${extensionId},extensionLocation=${extensionLocation}): webviewZone → ${webviewZone}`);
		const remove = () => {
			consoleObservableLogger.debug('>>> Entering remove()');
			disposables.dispose();
			this._proxy.$onDidDispose(handle);
			this._insets.delete(handle);
			consoleObservableLogger.debug('<<< Exiting remove()');
		};

		disposables.add(editor.onDidChangeModel(remove));
		disposables.add(editor.onDidDispose(remove));
		disposables.add(webviewZone);
		disposables.add(webview);
		disposables.add(webview.onMessage(msg => this._proxy.$onDidReceiveMessage(handle, msg.message)));

		this._insets.set(handle, webviewZone);
	}

	$disposeEditorInset(handle: number): void {
		consoleObservableLogger.debug(`>>> Entering $disposeEditorInset(handle=${handle})`);
		const inset = this.getInset(handle);
		consoleObservableLogger.debug(`$disposeEditorInset(handle=${handle}): inset → ${inset}`);
		this._insets.delete(handle);
		inset.dispose();
		consoleObservableLogger.debug(`<<< Exiting $disposeEditorInset(handle=${handle})`);
	}

	$setHtml(handle: number, value: string): void {
		consoleObservableLogger.debug(`>>> Entering $setHtml(handle=${handle},value=${value})`);
		const inset = this.getInset(handle);
		consoleObservableLogger.debug(`$setHtml(handle=${handle},value=${value}): inset → ${inset}`);
		inset.webview.setHtml(value);
		consoleObservableLogger.debug(`<<< Exiting $setHtml(handle=${handle},value=${value})`);
	}

	$setOptions(handle: number, options: IWebviewContentOptions): void {
		consoleObservableLogger.debug(`>>> Entering $setOptions(handle=${handle},options=${options})`);
		const inset = this.getInset(handle);
		consoleObservableLogger.debug(`$setOptions(handle=${handle},options=${options}): inset → ${inset}`);
		inset.webview.contentOptions = reviveWebviewContentOptions(options);
		consoleObservableLogger.debug(`<<< Exiting $setOptions(handle=${handle},options=${options})`);
	}

	async $postMessage(handle: number, value: unknown): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering $postMessage(handle=${handle},value=${value})`);
		const inset = this.getInset(handle);
		consoleObservableLogger.debug(`$postMessage(handle=${handle},value=${value}): inset → ${inset}`);
		inset.webview.postMessage(value);
		consoleObservableLogger.debug(`<<< Exiting $postMessage(handle=${handle},value=${value})`);
		return true;
	}

	private getInset(handle: number): EditorWebviewZone {
		const inset = this._insets.get(handle);
		consoleObservableLogger.debug(`getInset(handle=${handle}): inset → ${inset}`);
		if (!inset) {
			consoleObservableLogger.debug(`>>> Entering getInset(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getInset(handle=${handle})`);
			throw new Error('Unknown inset');
		}
		return inset;
	}
}
