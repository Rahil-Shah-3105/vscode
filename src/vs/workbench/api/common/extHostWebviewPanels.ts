/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import * as typeConverters from './extHostTypeConverters.js';
import { serializeWebviewOptions, ExtHostWebview, ExtHostWebviews, toExtensionData, shouldSerializeBuffersForPostMessage } from './extHostWebview.js';
import { IExtHostWorkspace } from './extHostWorkspace.js';
import { EditorGroupColumn } from '../../services/editor/common/editorGroupColumn.js';
import type * as vscode from 'vscode';
import * as extHostProtocol from './extHost.protocol.js';
import * as extHostTypes from './extHostTypes.js';
consoleObservableLogger = new ConsoleObservableLogger();

class ExtHostWebviewPanel extends Disposable implements vscode.WebviewPanel {

	readonly #handle: extHostProtocol.WebviewHandle;
	readonly #proxy: extHostProtocol.MainThreadWebviewPanelsShape;
	readonly #viewType: string;

	readonly #webview: ExtHostWebview;
	readonly #options: vscode.WebviewPanelOptions;

	#title: string;
	#iconPath?: vscode.IconPath;
	#viewColumn: vscode.ViewColumn | undefined = undefined;
	#visible: boolean = true;
	#active: boolean;
	#isDisposed: boolean = false;

	readonly #onDidDispose = this._register(new Emitter<void>());
	public readonly onDidDispose = this.#onDidDispose.event;

	readonly #onDidChangeViewState = this._register(new Emitter<vscode.WebviewPanelOnDidChangeViewStateEvent>());
	public readonly onDidChangeViewState = this.#onDidChangeViewState.event;

	constructor(
		handle: extHostProtocol.WebviewHandle,
		proxy: extHostProtocol.MainThreadWebviewPanelsShape,
		webview: ExtHostWebview,
		params: {
			viewType: string;
			title: string;
			viewColumn: vscode.ViewColumn | undefined;
			panelOptions: vscode.WebviewPanelOptions;
			active: boolean;
		}
	) {
		super();
		this.#handle = handle;
		this.#proxy = proxy;
		this.#webview = webview;
		this.#viewType = params.viewType;
		this.#options = params.panelOptions;
		this.#viewColumn = params.viewColumn;
		this.#title = params.title;
		this.#active = params.active;
	}

	public override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		if (this.#isDisposed) {
			return;
		}

		this.#isDisposed = true;
		this.#onDidDispose.fire();

		this.#proxy.$disposeWebview(this.#handle);
		this.#webview.dispose();

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	get webview() {
		consoleObservableLogger.debug('>>> Entering webview()');
		this.assertNotDisposed();
		consoleObservableLogger.debug('<<< Exiting webview()');
		return this.#webview;
	}

	get viewType(): string {
		this.assertNotDisposed();
		return this.#viewType;
	}

	get title(): string {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering title(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting title(value=${value})`);
		return this.#title;
	}

	set title(value: string) {
		this.assertNotDisposed();
		if (this.#title !== value) {
			this.#title = value;
			this.#proxy.$setTitle(this.#handle, value);
		}
	}

	get iconPath(): vscode.IconPath | undefined {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering iconPath(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting iconPath(value=${value})`);
		return this.#iconPath;
	}

	set iconPath(value: vscode.IconPath | undefined) {
		this.assertNotDisposed();
		if (this.#iconPath !== value) {
			this.#iconPath = value;

			if (URI.isUri(value)) {
				this.#proxy.$setIconPath(this.#handle, { light: value, dark: value });
			} else {
				this.#proxy.$setIconPath(this.#handle, value as { light: URI; dark: URI } | vscode.ThemeIcon);
			}
		}
	}

	get options() {
		consoleObservableLogger.debug('>>> Entering options()');
		consoleObservableLogger.debug('<<< Exiting options()');
		return this.#options;
	}

	get viewColumn(): vscode.ViewColumn | undefined {
		this.assertNotDisposed();
		if (typeof this.#viewColumn === 'number' && this.#viewColumn < 0) {
			// We are using a symbolic view column
			// Return undefined instead to indicate that the real view column is currently unknown but will be resolved.
			return undefined;
		}
		return this.#viewColumn;
	}

	public get active(): boolean {
		this.assertNotDisposed();
		return this.#active;
	}

	public get visible(): boolean {
		this.assertNotDisposed();
		return this.#visible;
	}

	_updateViewState(newState: { active: boolean; visible: boolean; viewColumn: vscode.ViewColumn }) {
		consoleObservableLogger.debug(`>>> Entering _updateViewState(newState=${newState})`);
		if (this.#isDisposed) {
			return;
		}

		if (this.active !== newState.active || this.visible !== newState.visible || this.viewColumn !== newState.viewColumn) {
			this.#active = newState.active;
			this.#visible = newState.visible;
			this.#viewColumn = newState.viewColumn;
			this.#onDidChangeViewState.fire({ webviewPanel: this });
		}
		consoleObservableLogger.debug(`<<< Exiting _updateViewState(newState=${newState})`);
	}

	public reveal(viewColumn?: vscode.ViewColumn, preserveFocus?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering reveal(viewColumn=${viewColumn},preserveFocus=${preserveFocus})`);
		this.assertNotDisposed();
		this.#proxy.$reveal(this.#handle, {
			viewColumn: typeof viewColumn === 'undefined' ? undefined : typeConverters.ViewColumn.from(viewColumn),
			preserveFocus: !!preserveFocus
		});
		consoleObservableLogger.debug(`<<< Exiting reveal(viewColumn=${viewColumn},preserveFocus=${preserveFocus})`);
	}

	private assertNotDisposed() {
		consoleObservableLogger.debug('>>> Entering assertNotDisposed()');
		if (this.#isDisposed) {
			consoleObservableLogger.debug('<<< Exiting assertNotDisposed()');
			throw new Error('Webview is disposed');
		}
	}
}

export class ExtHostWebviewPanels extends Disposable implements extHostProtocol.ExtHostWebviewPanelsShape {

	private static newHandle(): extHostProtocol.WebviewHandle {
		consoleObservableLogger.debug('>>> Entering newHandle()');
		consoleObservableLogger.debug('<<< Exiting newHandle()');
		return generateUuid();
	}

	private readonly _proxy: extHostProtocol.MainThreadWebviewPanelsShape;

	private readonly _webviewPanels = new Map<extHostProtocol.WebviewHandle, ExtHostWebviewPanel>();

	private readonly _serializers = new Map<string, {
		readonly serializer: vscode.WebviewPanelSerializer;
		readonly extension: IExtensionDescription;
	}>();

	constructor(
		mainContext: extHostProtocol.IMainContext,
		private readonly webviews: ExtHostWebviews,
		private readonly workspace: IExtHostWorkspace | undefined,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},webviews=${webviews},workspace=${workspace})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(handle=${handle},proxy=${proxy},webview=${webview},params=${params})`);
		this._proxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadWebviewPanels);
	}

	public override dispose(): void {
		super.dispose();

		this._webviewPanels.forEach(value => value.dispose());
		this._webviewPanels.clear();
	}

	public createWebviewPanel(
		extension: IExtensionDescription,
		viewType: string,
		title: string,
		showOptions: vscode.ViewColumn | { viewColumn: vscode.ViewColumn; preserveFocus?: boolean },
		options: (vscode.WebviewPanelOptions & vscode.WebviewOptions) = {},
	): vscode.WebviewPanel {
		consoleObservableLogger.debug(`>>> Entering createWebviewPanel(extension=${extension},viewType=${viewType},title=${title},showOptions=${showOptions},options=${options})`);
		const viewColumn = typeof showOptions === 'object' ? showOptions.viewColumn : showOptions;
		consoleObservableLogger.debug(`createWebviewPanel(extension=${extension},viewType=${viewType},title=${title},showOptions=${showOptions},options=${options}): viewColumn → ${viewColumn}`);
		const webviewShowOptions = {
			viewColumn: typeConverters.ViewColumn.from(viewColumn),
			preserveFocus: typeof showOptions === 'object' && !!showOptions.preserveFocus
		};

		const serializeBuffersForPostMessage = shouldSerializeBuffersForPostMessage(extension);
		consoleObservableLogger.debug(`createWebviewPanel(extension=${extension},viewType=${viewType},title=${title},showOptions=${showOptions},options=${options}): serializeBuffersForPostMessage → ${serializeBuffersForPostMessage}`);
		const handle = ExtHostWebviewPanels.newHandle();
		this._proxy.$createWebviewPanel(toExtensionData(extension), handle, viewType, {
			title,
			panelOptions: serializeWebviewPanelOptions(options),
			webviewOptions: serializeWebviewOptions(extension, this.workspace, options),
			serializeBuffersForPostMessage,
		}, webviewShowOptions);

		const webview = this.webviews.createNewWebview(handle, options, extension);
		const panel = this.createNewWebviewPanel(handle, viewType, title, viewColumn, options, webview, true);

		consoleObservableLogger.debug(`<<< Exiting createWebviewPanel(extension=${extension},viewType=${viewType},title=${title},showOptions=${showOptions},options=${options})`);
		return panel;
	}

	public $onDidChangeWebviewPanelViewStates(newStates: extHostProtocol.WebviewPanelViewStateData): void {
		const handles = Object.keys(newStates);
		consoleObservableLogger.debug(`$onDidChangeWebviewPanelViewStates(newStates=${newStates}): handles → ${handles}`);
		// Notify webviews of state changes in the following order:
		// - Non-visible
		// - Visible
		// - Active
		handles.sort((a, b) => {
			consoleObservableLogger.debug(`>>> Entering $onDidChangeWebviewPanelViewStates(newStates=${newStates})`);
			const stateA = newStates[a];
			const stateB = newStates[b];
			if (stateA.active) {
				return 1;
			}
			if (stateB.active) {
				return -1;
			}
			consoleObservableLogger.debug(`<<< Exiting $onDidChangeWebviewPanelViewStates(newStates=${newStates})`);
			return (+stateA.visible) - (+stateB.visible);
		});

		for (const handle of handles) {
			const panel = this.getWebviewPanel(handle);
			if (!panel) {
				continue;
			}

			consoleObservableLogger.debug(`$onDidChangeWebviewPanelViewStates(newStates=${newStates}): panel → ${panel}`);
			const newState = newStates[handle];
			panel._updateViewState({
				active: newState.active,
				visible: newState.visible,
				viewColumn: typeConverters.ViewColumn.to(newState.position),
			});
		}
	}

	async $onDidDisposeWebviewPanel(handle: extHostProtocol.WebviewHandle): Promise<void> {
		const panel = this.getWebviewPanel(handle);
		panel?.dispose();

		this._webviewPanels.delete(handle);
		this.webviews.deleteWebview(handle);
	}

	public registerWebviewPanelSerializer(
		extension: IExtensionDescription,
		viewType: string,
		serializer: vscode.WebviewPanelSerializer
	): vscode.Disposable {
		if (this._serializers.has(viewType)) {
			consoleObservableLogger.debug(`>>> Entering registerWebviewPanelSerializer(extension=${extension},viewType=${viewType},serializer=${serializer})`);
			consoleObservableLogger.debug(`<<< Exiting registerWebviewPanelSerializer(extension=${extension},viewType=${viewType},serializer=${serializer})`);
			throw new Error(`Serializer for '${viewType}' already registered`);
		}

		this._serializers.set(viewType, { serializer, extension });
		this._proxy.$registerSerializer(viewType, {
			serializeBuffersForPostMessage: shouldSerializeBuffersForPostMessage(extension)
		});

		return new extHostTypes.Disposable(() => {
			this._serializers.delete(viewType);
			this._proxy.$unregisterSerializer(viewType);
		});
	}

	async $deserializeWebviewPanel(
		webviewHandle: extHostProtocol.WebviewHandle,
		viewType: string,
		initData: {
			title: string;
			state: any;
			webviewOptions: extHostProtocol.IWebviewContentOptions;
			panelOptions: extHostProtocol.IWebviewPanelOptions;
			active: boolean;
		},
		position: EditorGroupColumn
	): Promise<void> {
		const entry = this._serializers.get(viewType);
		consoleObservableLogger.debug(`$deserializeWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},initData=${initData},position=${position}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering $deserializeWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},initData=${initData},position=${position})`);
			throw new Error(`No serializer found for '${viewType}'`);
		}
		const { serializer, extension } = entry;

		const webview = this.webviews.createNewWebview(webviewHandle, initData.webviewOptions, extension);
		const revivedPanel = this.createNewWebviewPanel(webviewHandle, viewType, initData.title, position, initData.panelOptions, webview, initData.active);
		await serializer.deserializeWebviewPanel(revivedPanel, initData.state);
		consoleObservableLogger.debug(`$deserializeWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},initData=${initData},position=${position}): revivedPanel → ${revivedPanel}`);
	}

	public createNewWebviewPanel(webviewHandle: string, viewType: string, title: string, position: vscode.ViewColumn, options: extHostProtocol.IWebviewPanelOptions, webview: ExtHostWebview, active: boolean) {
		consoleObservableLogger.debug(`>>> Entering createNewWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},position=${position},options=${options},webview=${webview},active=${active})`);
		const panel = new ExtHostWebviewPanel(webviewHandle, this._proxy, webview, { viewType, title, viewColumn: position, panelOptions: options, active });
		this._webviewPanels.set(webviewHandle, panel);
		consoleObservableLogger.debug(`createNewWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},position=${position},options=${options},webview=${webview},active=${active}): panel → ${panel}`);
		consoleObservableLogger.debug(`<<< Exiting createNewWebviewPanel(webviewHandle=${webviewHandle},viewType=${viewType},title=${title},position=${position},options=${options},webview=${webview},active=${active})`);
		return panel;
	}

	public getWebviewPanel(handle: extHostProtocol.WebviewHandle): ExtHostWebviewPanel | undefined {
		consoleObservableLogger.debug(`>>> Entering getWebviewPanel(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getWebviewPanel(handle=${handle})`);
		return this._webviewPanels.get(handle);
	}
}

function serializeWebviewPanelOptions(options: vscode.WebviewPanelOptions): extHostProtocol.IWebviewPanelOptions {
	consoleObservableLogger.debug(`>>> Entering serializeWebviewPanelOptions(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting serializeWebviewPanelOptions(options=${options})`);
	return {
		enableFindWidget: options.enableFindWidget,
		retainContextWhenHidden: options.retainContextWhenHidden,
	};
}
