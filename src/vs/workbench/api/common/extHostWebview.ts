/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../base/common/buffer.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import * as objects from '../../../base/common/objects.js';
import { URI } from '../../../base/common/uri.js';
import { normalizeVersion, parseVersion } from '../../../platform/extensions/common/extensionValidator.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ILogService } from '../../../platform/log/common/log.js';
import { IExtHostApiDeprecationService } from './extHostApiDeprecationService.js';
import { deserializeWebviewMessage, serializeWebviewMessage } from './extHostWebviewMessaging.js';
import { IExtHostWorkspace } from './extHostWorkspace.js';
import { WebviewRemoteInfo, asWebviewUri, webviewGenericCspSource } from '../../contrib/webview/common/webview.js';
import { SerializableObjectWithBuffers } from '../../services/extensions/common/proxyIdentifier.js';
import type * as vscode from 'vscode';
import * as extHostProtocol from './extHost.protocol.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class ExtHostWebview implements vscode.Webview {

	readonly #handle: extHostProtocol.WebviewHandle;
	readonly #proxy: extHostProtocol.MainThreadWebviewsShape;
	readonly #deprecationService: IExtHostApiDeprecationService;

	readonly #remoteInfo: WebviewRemoteInfo;
	readonly #workspace: IExtHostWorkspace | undefined;
	readonly #extension: IExtensionDescription;

	#html: string = '';
	#options: vscode.WebviewOptions;
	#isDisposed: boolean = false;
	#hasCalledAsWebviewUri = false;

	#serializeBuffersForPostMessage: boolean;
	#shouldRewriteOldResourceUris: boolean;

	constructor(
		handle: extHostProtocol.WebviewHandle,
		proxy: extHostProtocol.MainThreadWebviewsShape,
		options: vscode.WebviewOptions,
		remoteInfo: WebviewRemoteInfo,
		workspace: IExtHostWorkspace | undefined,
		extension: IExtensionDescription,
		deprecationService: IExtHostApiDeprecationService,
	) {
		this.#handle = handle;
		this.#proxy = proxy;
		this.#options = options;
		this.#remoteInfo = remoteInfo;
		this.#workspace = workspace;
		this.#extension = extension;
		this.#serializeBuffersForPostMessage = shouldSerializeBuffersForPostMessage(extension);
		this.#shouldRewriteOldResourceUris = shouldTryRewritingOldResourceUris(extension);
		this.#deprecationService = deprecationService;
	}

	/* internal */ readonly _onMessageEmitter = new Emitter<any>();
	public readonly onDidReceiveMessage: Event<any> = this._onMessageEmitter.event;

	readonly #onDidDisposeEmitter = new Emitter<void>();
	/* internal */ readonly _onDidDispose: Event<void> = this.#onDidDisposeEmitter.event;

	public dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.#isDisposed = true;

		this.#onDidDisposeEmitter.fire();

		this.#onDidDisposeEmitter.dispose();
		this._onMessageEmitter.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public asWebviewUri(resource: vscode.Uri): vscode.Uri {
		consoleObservableLogger.debug(`>>> Entering asWebviewUri(resource=${resource})`);
		this.#hasCalledAsWebviewUri = true;
		consoleObservableLogger.debug(`<<< Exiting asWebviewUri(resource=${resource})`);
		return asWebviewUri(resource, this.#remoteInfo);
	}

	public get cspSource(): string {
		const extensionLocation = this.#extension.extensionLocation;
		if (extensionLocation.scheme === Schemas.https || extensionLocation.scheme === Schemas.http) {
			// The extension is being served up from a CDN.
			// Also include the CDN in the default csp.
			let extensionCspRule = extensionLocation.toString();
			if (!extensionCspRule.endsWith('/')) {
				// Always treat the location as a directory so that we allow all content under it
				extensionCspRule += '/';
			}
			return extensionCspRule + ' ' + webviewGenericCspSource;
		}
		return webviewGenericCspSource;
	}

	public get html(): string {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering html(value=${value})`);
		return this.#html;
	}

	public set html(value: string) {
		this.assertNotDisposed();
		if (this.#html !== value) {
			this.#html = value;
			if (this.#shouldRewriteOldResourceUris && !this.#hasCalledAsWebviewUri && /(["'])vscode-resource:([^\s'"]+?)(["'])/i.test(value)) {
				this.#hasCalledAsWebviewUri = true;
				this.#deprecationService.report('Webview vscode-resource: uris', this.#extension,
					`Please migrate to use the 'webview.asWebviewUri' api instead: https://aka.ms/vscode-webview-use-aswebviewuri`);
			}
			this.#proxy.$setHtml(this.#handle, this.rewriteOldResourceUrlsIfNeeded(value));
		}
	}

	public get options(): vscode.WebviewOptions {
		this.assertNotDisposed();
		consoleObservableLogger.debug(`>>> Entering options(newOptions=${newOptions})`);
		consoleObservableLogger.debug(`<<< Exiting options(newOptions=${newOptions})`);
		return this.#options;
	}

	public set options(newOptions: vscode.WebviewOptions) {
		this.assertNotDisposed();

		if (!objects.equals(this.#options, newOptions)) {
			this.#proxy.$setOptions(this.#handle, serializeWebviewOptions(this.#extension, this.#workspace, newOptions));
		}

		this.#options = newOptions;
	}

	public async postMessage(message: any): Promise<boolean> {
		if (this.#isDisposed) {
			consoleObservableLogger.debug(`>>> Entering postMessage(message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting postMessage(message=${message})`);
			return false;
		}
		const serialized = serializeWebviewMessage(message, { serializeBuffersForPostMessage: this.#serializeBuffersForPostMessage });
		consoleObservableLogger.debug(`postMessage(message=${message}): serialized → ${serialized}`);
		return this.#proxy.$postMessage(this.#handle, serialized.message, ...serialized.buffers);
	}

	private assertNotDisposed() {
		consoleObservableLogger.debug('>>> Entering assertNotDisposed()');
		if (this.#isDisposed) {
			consoleObservableLogger.debug('<<< Exiting assertNotDisposed()');
			throw new Error('Webview is disposed');
		}
	}

	private rewriteOldResourceUrlsIfNeeded(value: string): string {
		if (!this.#shouldRewriteOldResourceUris) {
			consoleObservableLogger.debug(`>>> Entering rewriteOldResourceUrlsIfNeeded(value=${value})`);
			return value;
		}

		const isRemote = this.#extension.extensionLocation?.scheme === Schemas.vscodeRemote;
		const remoteAuthority = this.#extension.extensionLocation.scheme === Schemas.vscodeRemote ? this.#extension.extensionLocation.authority : undefined;
		return value
			.replace(/(["'])(?:vscode-resource):(\/\/([^\s\/'"]+?)(?=\/))?([^\s'"]+?)(["'])/gi, (_match, startQuote, _1, scheme, path, endQuote) => {
				const uri = URI.from({
					scheme: scheme || 'file',
					path: decodeURIComponent(path),
				});
				const webviewUri = asWebviewUri(uri, { isRemote, authority: remoteAuthority }).toString();
				return `${startQuote}${webviewUri}${endQuote}`;
			})
			.replace(/(["'])(?:vscode-webview-resource):(\/\/[^\s\/'"]+\/([^\s\/'"]+?)(?=\/))?([^\s'"]+?)(["'])/gi, (_match, startQuote, _1, scheme, path, endQuote) => {
				const uri = URI.from({
					scheme: scheme || 'file',
					path: decodeURIComponent(path),
				});
				const webviewUri = asWebviewUri(uri, { isRemote, authority: remoteAuthority }).toString();
				return `${startQuote}${webviewUri}${endQuote}`;
			});
	}
}

export function shouldSerializeBuffersForPostMessage(extension: IExtensionDescription): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldSerializeBuffersForPostMessage(extension=${extension})`);
	try {
		const version = normalizeVersion(parseVersion(extension.engines.vscode));
		consoleObservableLogger.debug(`shouldSerializeBuffersForPostMessage(extension=${extension}): version → ${version}`);
		return !!version && version.majorBase >= 1 && version.minorBase >= 57;
	} catch {
		consoleObservableLogger.error(`Exception in shouldSerializeBuffersForPostMessage(extension=${extension}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting shouldSerializeBuffersForPostMessage(extension=${extension})`);
		return false;
	}
}

function shouldTryRewritingOldResourceUris(extension: IExtensionDescription): boolean {
	try {
		const version = normalizeVersion(parseVersion(extension.engines.vscode));
		consoleObservableLogger.debug(`shouldTryRewritingOldResourceUris(extension=${extension}): version → ${version}`);
		if (!version) {
			consoleObservableLogger.debug(`>>> Entering shouldTryRewritingOldResourceUris(extension=${extension})`);
			consoleObservableLogger.error(`Exception in shouldTryRewritingOldResourceUris(extension=${extension}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting shouldTryRewritingOldResourceUris(extension=${extension})`);
			return false;
		}

		return version.majorBase < 1 || (version.majorBase === 1 && version.minorBase < 60);
	} catch {
		return false;
	}
}

export class ExtHostWebviews extends Disposable implements extHostProtocol.ExtHostWebviewsShape {

	private readonly _webviewProxy: extHostProtocol.MainThreadWebviewsShape;

	private readonly _webviews = new Map<extHostProtocol.WebviewHandle, ExtHostWebview>();

	constructor(
		mainContext: extHostProtocol.IMainContext,
		private readonly remoteInfo: WebviewRemoteInfo,
		private readonly workspace: IExtHostWorkspace | undefined,
		private readonly _logService: ILogService,
		private readonly _deprecationService: IExtHostApiDeprecationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},remoteInfo=${remoteInfo},workspace=${workspace},_logService=${_logService},_deprecationService=${_deprecationService})`);
		this._webviewProxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadWebviews);
		consoleObservableLogger.debug(`<<< Exiting constructor(mainContext=${mainContext},remoteInfo=${remoteInfo},workspace=${workspace},_logService=${_logService},_deprecationService=${_deprecationService})`);
	}

	public override dispose(): void {
		super.dispose();

		for (const webview of this._webviews.values()) {
			webview.dispose();
		}
		this._webviews.clear();
	}

	public $onMessage(
		handle: extHostProtocol.WebviewHandle,
		jsonMessage: string,
		buffers: SerializableObjectWithBuffers<VSBuffer[]>
	): void {
		const webview = this.getWebview(handle);
		consoleObservableLogger.debug(`$onMessage(handle=${handle},jsonMessage=${jsonMessage},buffers=${buffers}): webview → ${webview}`);
		if (webview) {
			consoleObservableLogger.debug(`>>> Entering $onMessage(handle=${handle},jsonMessage=${jsonMessage},buffers=${buffers})`);
			const { message } = deserializeWebviewMessage(jsonMessage, buffers.value);
			webview._onMessageEmitter.fire(message);
			consoleObservableLogger.debug(`<<< Exiting $onMessage(handle=${handle},jsonMessage=${jsonMessage},buffers=${buffers})`);
		}
	}

	public $onMissingCsp(
		_handle: extHostProtocol.WebviewHandle,
		extensionId: string
	): void {
		consoleObservableLogger.debug(`>>> Entering $onMissingCsp(_handle=${_handle},extensionId=${extensionId})`);
		this._logService.warn(`${extensionId} created a webview without a content security policy: https://aka.ms/vscode-webview-missing-csp`);
		consoleObservableLogger.debug(`<<< Exiting $onMissingCsp(_handle=${_handle},extensionId=${extensionId})`);
	}

	public createNewWebview(handle: string, options: extHostProtocol.IWebviewContentOptions, extension: IExtensionDescription): ExtHostWebview {
		const webview = new ExtHostWebview(handle, this._webviewProxy, reviveOptions(options), this.remoteInfo, this.workspace, extension, this._deprecationService);
		consoleObservableLogger.debug(`createNewWebview(handle=${handle},options=${options},extension=${extension}): webview → ${webview}`);
		this._webviews.set(handle, webview);

		const sub = webview._onDidDispose(() => {
			consoleObservableLogger.debug(`>>> Entering createNewWebview(handle=${handle},options=${options},extension=${extension})`);
			sub.dispose();
			consoleObservableLogger.debug(`<<< Exiting createNewWebview(handle=${handle},options=${options},extension=${extension})`);
			this.deleteWebview(handle);
		});

		return webview;
	}

	/**
	 * Ensures that the main thread side of the webview has `localResourceRoots`
	 * populated when the caller did not supply any.
	 *
	 * This honors the documented `WebviewOptions.localResourceRoots` contract
	 * ("Default to ... the workspace folders and the extension's install
	 * directory") for code paths that construct the webview's content options
	 * outside of the extension host (e.g. custom editors), where the main
	 * thread starts with empty content options.
	 */
	public ensureDefaultContentOptions(handle: extHostProtocol.WebviewHandle, contentOptions: extHostProtocol.IWebviewContentOptions, extension: IExtensionDescription): void {
		if (contentOptions.localResourceRoots) {
			consoleObservableLogger.debug(`>>> Entering ensureDefaultContentOptions(handle=${handle},contentOptions=${contentOptions},extension=${extension})`);
			consoleObservableLogger.debug(`<<< Exiting ensureDefaultContentOptions(handle=${handle},contentOptions=${contentOptions},extension=${extension})`);
			return;
		}
		this._webviewProxy.$setOptions(handle, {
			...contentOptions,
			localResourceRoots: getDefaultLocalResourceRoots(extension, this.workspace),
		});
	}

	public deleteWebview(handle: string) {
		consoleObservableLogger.debug(`>>> Entering deleteWebview(handle=${handle})`);
		this._webviews.delete(handle);
		consoleObservableLogger.debug(`<<< Exiting deleteWebview(handle=${handle})`);
	}

	private getWebview(handle: extHostProtocol.WebviewHandle): ExtHostWebview | undefined {
		consoleObservableLogger.debug(`>>> Entering getWebview(handle=${handle})`);
		consoleObservableLogger.debug(`<<< Exiting getWebview(handle=${handle})`);
		return this._webviews.get(handle);
	}
}

export function toExtensionData(extension: IExtensionDescription): extHostProtocol.WebviewExtensionDescription {
	consoleObservableLogger.debug(`>>> Entering toExtensionData(extension=${extension})`);
	consoleObservableLogger.debug(`<<< Exiting toExtensionData(extension=${extension})`);
	return { id: extension.identifier, location: extension.extensionLocation };
}

export function serializeWebviewOptions(
	extension: IExtensionDescription,
	workspace: IExtHostWorkspace | undefined,
	options: vscode.WebviewOptions,
): extHostProtocol.IWebviewContentOptions {
	return {
		enableCommandUris: options.enableCommandUris,
		enableScripts: options.enableScripts,
		enableForms: options.enableForms,
		portMapping: options.portMapping,
		localResourceRoots: options.localResourceRoots || getDefaultLocalResourceRoots(extension, workspace)
	};
}

function reviveOptions(options: extHostProtocol.IWebviewContentOptions): vscode.WebviewOptions {
	consoleObservableLogger.debug(`>>> Entering reviveOptions(options=${options})`);
	consoleObservableLogger.debug(`<<< Exiting reviveOptions(options=${options})`);
	return {
		enableCommandUris: options.enableCommandUris,
		enableScripts: options.enableScripts,
		enableForms: options.enableForms,
		portMapping: options.portMapping,
		localResourceRoots: options.localResourceRoots?.map(components => URI.from(components)),
	};
}

function getDefaultLocalResourceRoots(
	extension: IExtensionDescription,
	workspace: IExtHostWorkspace | undefined,
): URI[] {
	return [
		...(workspace?.getWorkspaceFolders() || []).map(x => x.uri),
		extension.extensionLocation,
	];
}
