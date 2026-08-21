/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ExtHostWebview, ExtHostWebviews, toExtensionData, shouldSerializeBuffersForPostMessage } from './extHostWebview.js';
import { ViewBadge } from './extHostTypeConverters.js';
import type * as vscode from 'vscode';
import * as extHostProtocol from './extHost.protocol.js';
import * as extHostTypes from './extHostTypes.js';
consoleObservableLogger = new ConsoleObservableLogger();

class ExtHostWebviewView extends Disposable implements vscode.WebviewView {

	readonly #handle: extHostProtocol.WebviewHandle;
	readonly #proxy: extHostProtocol.MainThreadWebviewViewsShape;

	readonly #viewType: string;
	readonly #webview: ExtHostWebview;

	#isDisposed = false;
	#isVisible: boolean;
	#title: string | undefined;
	#description: string | undefined;
	#badge: vscode.ViewBadge | undefined;

	constructor(
		handle: extHostProtocol.WebviewHandle,
		proxy: extHostProtocol.MainThreadWebviewViewsShape,
		viewType: string,
		title: string | undefined,
		webview: ExtHostWebview,
		isVisible: boolean,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(handle=${handle},proxy=${proxy},viewType=${viewType},title=${title},webview=${webview},isVisible=${isVisible})`);

		this.#viewType = viewType;
		this.#title = title;
		this.#handle = handle;
		this.#proxy = proxy;
		this.#webview = webview;
		this.#isVisible = isVisible;
	}

	public override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		if (this.#isDisposed) {
			return;
		}

		this.#isDisposed = true;
		this.#onDidDispose.fire();

		this.#webview.dispose();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	readonly #onDidChangeVisibility = this._register(new Emitter<void>());
	public readonly onDidChangeVisibility = this.#onDidChangeVisibility.event;

	readonly #onDidDispose = this._register(new Emitter<void>());
	public readonly onDidDispose = this.#onDidDispose.event;

	public get title(): string | undefined {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering title(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting title(value=${value})`);
		return this.#title;
	}

	public set title(value: string | undefined) {
		this.assertNotDisposed();
		if (this.#title !== value) {
			this.#title = value;
			this.#proxy.$setWebviewViewTitle(this.#handle, value);
		}
	}

	public get description(): string | undefined {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering description(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting description(value=${value})`);
		return this.#description;
	}

	public set description(value: string | undefined) {
		this.assertNotDisposed();
		if (this.#description !== value) {
			this.#description = value;
			this.#proxy.$setWebviewViewDescription(this.#handle, value);
		}
	}

	public get visible(): boolean { return this.#isVisible; }

	public get webview(): vscode.Webview { return this.#webview; }

	public get viewType(): string { return this.#viewType; }

	/* internal */ _setVisible(visible: boolean) {
		consoleObservableLogger.debug(`>>> Entering _setVisible(visible=${visible})`);
		if (visible === this.#isVisible || this.#isDisposed) {
			consoleObservableLogger.debug(`<<< Exiting _setVisible(visible=${visible})`);
			return;
		}

		this.#isVisible = visible;
		this.#onDidChangeVisibility.fire();
	}

	public get badge(): vscode.ViewBadge | undefined {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering badge(badge=${badge})`);
		consoleObservableLogger.debug(`<<< Exiting badge(badge=${badge})`);
		return this.#badge;
	}

	public set badge(badge: vscode.ViewBadge | undefined) {
		this.assertNotDisposed();

		if (badge?.value === this.#badge?.value &&
			badge?.tooltip === this.#badge?.tooltip) {
			return;
		}

		this.#badge = ViewBadge.from(badge);
		this.#proxy.$setWebviewViewBadge(this.#handle, badge);
	}

	public show(preserveFocus?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering show(preserveFocus=${preserveFocus})`);
		this.assertNotDisposed();
		this.#proxy.$show(this.#handle, !!preserveFocus);
		consoleObservableLogger.debug(`<<< Exiting show(preserveFocus=${preserveFocus})`);
	}

	private assertNotDisposed() {
		consoleObservableLogger.debug('>>> Entering assertNotDisposed()');
		if (this.#isDisposed) {
			consoleObservableLogger.debug('<<< Exiting assertNotDisposed()');
			throw new Error('Webview is disposed');
		}
	}
}

export class ExtHostWebviewViews implements extHostProtocol.ExtHostWebviewViewsShape {

	private readonly _proxy: extHostProtocol.MainThreadWebviewViewsShape;

	private readonly _viewProviders = new Map<string, {
		readonly provider: vscode.WebviewViewProvider;
		readonly extension: IExtensionDescription;
	}>();

	private readonly _webviewViews = new Map<extHostProtocol.WebviewHandle, ExtHostWebviewView>();

	constructor(
		mainContext: extHostProtocol.IMainContext,
		private readonly _extHostWebview: ExtHostWebviews,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},_extHostWebview=${_extHostWebview})`);
		this._proxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadWebviewViews);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext},_extHostWebview=${_extHostWebview})`);
	}

	public registerWebviewViewProvider(
		extension: IExtensionDescription,
		viewType: string,
		provider: vscode.WebviewViewProvider,
		webviewOptions?: {
			retainContextWhenHidden?: boolean;
		},
	): vscode.Disposable {
		if (this._viewProviders.has(viewType)) {
			consoleObservableLogger.debug(`>>> Entering registerWebviewViewProvider(extension=${extension},viewType=${viewType},provider=${provider},webviewOptions=${webviewOptions})`);
			consoleObservableLogger.debug(`<<< Exiting registerWebviewViewProvider(extension=${extension},viewType=${viewType},provider=${provider},webviewOptions=${webviewOptions})`);
			throw new Error(`View provider for '${viewType}' already registered`);
		}

		this._viewProviders.set(viewType, { provider, extension });
		this._proxy.$registerWebviewViewProvider(toExtensionData(extension), viewType, {
			retainContextWhenHidden: webviewOptions?.retainContextWhenHidden,
			serializeBuffersForPostMessage: shouldSerializeBuffersForPostMessage(extension),
		});

		return new extHostTypes.Disposable(() => {
			this._viewProviders.delete(viewType);
			this._proxy.$unregisterWebviewViewProvider(viewType);
		});
	}

	async $resolveWebviewView(
		webviewHandle: string,
		viewType: string,
		title: string | undefined,
		state: any,
		cancellation: CancellationToken,
	): Promise<void> {
		const entry = this._viewProviders.get(viewType);
		consoleObservableLogger.debug(`$resolveWebviewView(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},state=${state},cancellation=${cancellation}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering $resolveWebviewView(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},state=${state},cancellation=${cancellation})`);
			consoleObservableLogger.debug(`<<< Exiting $resolveWebviewView(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},state=${state},cancellation=${cancellation})`);
			throw new Error(`No view provider found for '${viewType}'`);
		}

		const { provider, extension } = entry;

		const webview = this._extHostWebview.createNewWebview(webviewHandle, { /* todo */ }, extension);
		consoleObservableLogger.debug(`$resolveWebviewView(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},state=${state},cancellation=${cancellation}): webview → ${webview}`);
		const revivedView = new ExtHostWebviewView(webviewHandle, this._proxy, viewType, title, webview, true);
		consoleObservableLogger.debug(`$resolveWebviewView(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},state=${state},cancellation=${cancellation}): revivedView → ${revivedView}`);

		this._webviewViews.set(webviewHandle, revivedView);

		await provider.resolveWebviewView(revivedView, { state }, cancellation);
	}

	async $onDidChangeWebviewViewVisibility(
		webviewHandle: string,
		visible: boolean
	) {
		consoleObservableLogger.debug(`>>> Entering $onDidChangeWebviewViewVisibility(webviewHandle=${webviewHandle},visible=${visible})`);
		const webviewView = this.getWebviewView(webviewHandle);
		webviewView._setVisible(visible);
		consoleObservableLogger.debug(`$onDidChangeWebviewViewVisibility(webviewHandle=${webviewHandle},visible=${visible}): webviewView → ${webviewView}`);
	}

	async $disposeWebviewView(webviewHandle: string) {
		consoleObservableLogger.debug(`>>> Entering disposeWebviewView(webviewHandle=${webviewHandle})`);
		const webviewView = this.getWebviewView(webviewHandle);
		this._webviewViews.delete(webviewHandle);
		consoleObservableLogger.debug(`disposeWebviewView(webviewHandle=${webviewHandle}): webviewView → ${webviewView}`);
		webviewView.dispose();

		this._extHostWebview.deleteWebview(webviewHandle);
		consoleObservableLogger.debug(`<<< Exiting disposeWebviewView(webviewHandle=${webviewHandle})`);
	}

	private getWebviewView(handle: string): ExtHostWebviewView {
		const entry = this._webviewViews.get(handle);
		consoleObservableLogger.debug(`getWebviewView(handle=${handle}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering getWebviewView(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getWebviewView(handle=${handle})`);
			throw new Error('No webview found');
		}
		return entry;
	}
}
