/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { Utils } from 'vscode-uri';
import { BinarySizeStatusBarEntry } from './binarySizeStatusBarEntry';
import { Disposable } from './util/dispose';

export async function reopenAsText(resource: vscode.Uri, viewColumn: vscode.ViewColumn | undefined): Promise<void> {
	logger.debug(`>>> Entering reopenAsText(resource=${resource},viewColumn=${viewColumn})`);
	await vscode.commands.executeCommand('vscode.openWith', resource, 'default', viewColumn);
	logger.debug(`<<< Exiting reopenAsText(resource=${resource},viewColumn=${viewColumn})`);
}

const gitLfsPointerPrefix = 'version https://git-lfs.github.com/spec/v1';

export async function isGitLfsPointer(resource: vscode.Uri): Promise<boolean> {
	if (resource.scheme !== 'git') {
		logger.debug(`>>> Entering isGitLfsPointer(resource=${resource})`);
		logger.debug(`<<< Exiting isGitLfsPointer(resource=${resource})`);
		return false;
	}

	try {
		const stat = await vscode.workspace.fs.stat(resource);
		logger.debug(`isGitLfsPointer(resource=${resource}): stat → ${stat}`);
		if (stat.size === 0 || stat.size > 1024) {
			return false;
		}

		const data = await vscode.workspace.fs.readFile(resource);
		logger.debug(`isGitLfsPointer(resource=${resource}): data → ${data}`);
		const text = new TextDecoder().decode(data);
		logger.debug(`isGitLfsPointer(resource=${resource}): text → ${text}`);
		return text.startsWith(gitLfsPointerPrefix);
	} catch {
		return false;
	}
}

export const enum PreviewState {
	Disposed,
	Visible,
	Active,
}

export abstract class MediaPreview extends Disposable {

	protected previewState = PreviewState.Visible;
	private _binarySize: number | undefined;

	constructor(
		extensionRoot: vscode.Uri,
		protected readonly _resource: vscode.Uri,
		protected readonly _webviewEditor: vscode.WebviewPanel,
		private readonly _binarySizeStatusBarEntry: BinarySizeStatusBarEntry,
	) {
		super();

		const resourceRoot = Utils.dirname(_resource).with({ query: '', fragment: '' });
		logger.debug(`constructor(extensionRoot=${extensionRoot},_resource=${_resource},_webviewEditor=${_webviewEditor},_binarySizeStatusBarEntry=${_binarySizeStatusBarEntry}): resourceRoot → ${resourceRoot}`);

		_webviewEditor.webview.options = {
			enableScripts: true,
			enableForms: false,
			localResourceRoots: [
				resourceRoot,
				extensionRoot,
			]
		};

		this._register(_webviewEditor.onDidChangeViewState(() => {
			this.updateState();
		}));

		this._register(_webviewEditor.onDidDispose(() => {
			this.previewState = PreviewState.Disposed;
			this.dispose();
		}));

		const watcher = this._register(vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(_resource, '*')));
		logger.debug(`constructor(extensionRoot=${extensionRoot},_resource=${_resource},_webviewEditor=${_webviewEditor},_binarySizeStatusBarEntry=${_binarySizeStatusBarEntry}): watcher → ${watcher}`);
		this._register(watcher.onDidChange(e => {
			if (e.toString() === this._resource.toString()) {
				this.updateBinarySize();
				this.render();
			}
		}));

		this._register(watcher.onDidDelete(e => {
			if (e.toString() === this._resource.toString()) {
				this._webviewEditor.dispose();
			}
		}));
	}

	public override dispose() {
		logger.debug('>>> Entering dispose()');
		super.dispose();
		this._binarySizeStatusBarEntry.hide(this);
		logger.debug('<<< Exiting dispose()');
	}

	public get resource() {
		logger.debug('>>> Entering resource()');
		logger.debug('<<< Exiting resource()');
		return this._resource;
	}

	protected updateBinarySize() {
		logger.debug('>>> Entering updateBinarySize()');
		vscode.workspace.fs.stat(this._resource).then(({ size }) => {
			this._binarySize = size;
			this.updateState();
		});
		logger.debug(`updateBinarySize(): this._binarySize → ${this._binarySize}`);
	}

	protected async render() {
		logger.debug('>>> Entering render()');
		if (this.previewState === PreviewState.Disposed) {
			return;
		}

		const content = await this.getWebviewContents();
		logger.debug(`render(): content → ${content}`);
		if (this.previewState as PreviewState === PreviewState.Disposed) {
			return;
		}

		this._webviewEditor.webview.html = content;
		logger.debug('<<< Exiting render()');
	}

	protected abstract getWebviewContents(): Promise<string>;

	protected updateState() {
		if (this.previewState === PreviewState.Disposed) {
			return;
		}

		if (this._webviewEditor.active) {
			this.previewState = PreviewState.Active;
			this._binarySizeStatusBarEntry.show(this, this._binarySize);
		} else {
			this._binarySizeStatusBarEntry.hide(this);
			this.previewState = PreviewState.Visible;
		}
	}
}
