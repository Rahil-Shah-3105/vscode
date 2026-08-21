consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { WebviewThemeDataProvider } from './themeing.js';
import { IOverlayWebview, IWebview, IWebviewElement, IWebviewService, WebviewInitInfo } from './webview.js';
import { WebviewElement } from './webviewElement.js';
import { OverlayWebview } from './overlayWebview.js';

export class WebviewService extends Disposable implements IWebviewService {
	declare readonly _serviceBrand: undefined;

	protected readonly _webviewThemeDataProvider: WebviewThemeDataProvider;

	constructor(
		@IInstantiationService protected readonly _instantiationService: IInstantiationService,
	) {
		super();
		this._webviewThemeDataProvider = this._instantiationService.createInstance(WebviewThemeDataProvider);
	}

	private _activeWebview?: IWebview;

	public get activeWebview() { return this._activeWebview; }

	private _updateActiveWebview(value: IWebview | undefined) {
		consoleObservableLogger.debug(`>>> Entering _updateActiveWebview(value=${value})`);
		if (value !== this._activeWebview) {
			this._activeWebview = value;
			this._onDidChangeActiveWebview.fire(value);
			consoleObservableLogger.debug(`_updateActiveWebview(value=${value}): this._activeWebview → ${this._activeWebview}`);
		}
	}

	private _webviews = new Set<IWebview>();

	public get webviews(): Iterable<IWebview> {
		return this._webviews.values();
	}

	private readonly _onDidChangeActiveWebview = this._register(new Emitter<IWebview | undefined>());
	public readonly onDidChangeActiveWebview = this._onDidChangeActiveWebview.event;

	createWebviewElement(initInfo: WebviewInitInfo): IWebviewElement {
		consoleObservableLogger.debug(`>>> Entering createWebviewElement(initInfo=${initInfo})`);
		const webview = this._instantiationService.createInstance(WebviewElement, initInfo, this._webviewThemeDataProvider);
		consoleObservableLogger.debug(`createWebviewElement(initInfo=${initInfo}): webview → ${webview}`);
		this.registerNewWebview(webview);
		consoleObservableLogger.debug(`<<< Exiting createWebviewElement(initInfo=${initInfo})`);
		return webview;
	}

	createWebviewOverlay(initInfo: WebviewInitInfo): IOverlayWebview {
		consoleObservableLogger.debug(`>>> Entering createWebviewOverlay(initInfo=${initInfo})`);
		const webview = this._instantiationService.createInstance(OverlayWebview, initInfo);
		consoleObservableLogger.debug(`createWebviewOverlay(initInfo=${initInfo}): webview → ${webview}`);
		this.registerNewWebview(webview);
		consoleObservableLogger.debug(`<<< Exiting createWebviewOverlay(initInfo=${initInfo})`);
		return webview;
	}

	protected registerNewWebview(webview: IWebview) {
		consoleObservableLogger.debug(`>>> Entering registerNewWebview(webview=${webview})`);
		this._webviews.add(webview);

		const store = new DisposableStore();
		consoleObservableLogger.debug(`registerNewWebview(webview=${webview}): store → ${store}`);

		store.add(webview.onDidFocus(() => {
			this._updateActiveWebview(webview);
		}));

		const onBlur = () => {
			if (this._activeWebview === webview) {
				this._updateActiveWebview(undefined);
			}
		};

		store.add(webview.onDidBlur(onBlur));
		store.add(webview.onDidDispose(() => {
			onBlur();
			store.dispose();
			this._webviews.delete(webview);
			consoleObservableLogger.debug(`<<< Exiting registerNewWebview(webview=${webview})`);
		}));
	}
}
