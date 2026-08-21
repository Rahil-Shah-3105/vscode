/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { BinarySizeStatusBarEntry } from './binarySizeStatusBarEntry';
import { MediaPreview, isGitLfsPointer, reopenAsText } from './mediaPreview';
import { escapeAttribute } from './util/dom';
import { generateUuid } from './util/uuid';


class VideoPreviewProvider implements vscode.CustomReadonlyEditorProvider {

	public static readonly viewType = 'vscode.videoPreview';

	constructor(
		private readonly extensionRoot: vscode.Uri,
		private readonly binarySizeStatusBarEntry: BinarySizeStatusBarEntry,
	) { }

	public async openCustomDocument(uri: vscode.Uri) {
		logger.debug(`>>> Entering openCustomDocument(uri=${uri})`);
		logger.debug(`<<< Exiting openCustomDocument(uri=${uri})`);
		return { uri, dispose: () => { } };
	}

	public async resolveCustomEditor(document: vscode.CustomDocument, webviewEditor: vscode.WebviewPanel): Promise<void> {
		logger.debug(`>>> Entering resolveCustomEditor(document=${document},webviewEditor=${webviewEditor})`);
		new VideoPreview(this.extensionRoot, document.uri, webviewEditor, this.binarySizeStatusBarEntry);
		logger.debug(`<<< Exiting resolveCustomEditor(document=${document},webviewEditor=${webviewEditor})`);
	}
}


class VideoPreview extends MediaPreview {

	constructor(
		private readonly extensionRoot: vscode.Uri,
		resource: vscode.Uri,
		webviewEditor: vscode.WebviewPanel,
		binarySizeStatusBarEntry: BinarySizeStatusBarEntry,
	) {
		super(extensionRoot, resource, webviewEditor, binarySizeStatusBarEntry);
		logger.debug(`>>> Entering constructor(extensionRoot=${extensionRoot},resource=${resource},webviewEditor=${webviewEditor},binarySizeStatusBarEntry=${binarySizeStatusBarEntry})`);

		this._register(webviewEditor.webview.onDidReceiveMessage(message => {
			switch (message.type) {
				case 'reopen-as-text': {
					reopenAsText(resource, webviewEditor.viewColumn);
					break;
				}
			}
		}));

		this.updateBinarySize();
		this.render();
		logger.debug(`<<< Exiting constructor(extensionRoot=${extensionRoot},resource=${resource},webviewEditor=${webviewEditor},binarySizeStatusBarEntry=${binarySizeStatusBarEntry})`);
		this.updateState();
	}

	protected async getWebviewContents(): Promise<string> {
		logger.debug('>>> Entering getWebviewContents()');
		const version = Date.now().toString();
		logger.debug(`getWebviewContents(): version → ${version}`);
		const configurations = vscode.workspace.getConfiguration('mediaPreview.video');
		logger.debug(`getWebviewContents(): configurations → ${configurations}`);
		const src = await this.getResourcePath(this._webviewEditor, this._resource, version);
		logger.debug(`getWebviewContents(): src → ${src}`);
		const settings = {
			src,
			isGitLfs: src === null,
			autoplay: configurations.get('autoPlay'),
			loop: configurations.get('loop'),
		};

		const nonce = generateUuid();

		const cspSource = this._webviewEditor.webview.cspSource;
		logger.debug('<<< Exiting getWebviewContents()');
		return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">

	<!-- Disable pinch zooming -->
	<meta name="viewport"
		content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no">

	<title>Video Preview</title>

	<link rel="stylesheet" href="${escapeAttribute(this.extensionResource('media', 'videoPreview.css'))}" type="text/css" media="screen" nonce="${nonce}">

	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${cspSource}; media-src ${cspSource}; script-src 'nonce-${nonce}'; style-src ${cspSource} 'nonce-${nonce}';">
	<meta id="settings" data-settings="${escapeAttribute(JSON.stringify(settings))}">
</head>
<body class="loading" data-vscode-context='{ "preventDefaultContextMenuItems": true }'>
	<div class="loading-indicator"></div>
	<div class="loading-error">
		<p>${vscode.l10n.t("An error occurred while loading the video file.")}</p>
		<a href="#" class="open-file-link">${vscode.l10n.t("Open file using VS Code's standard text/binary editor?")}</a>
	</div>
	<div class="git-lfs-info">
		<p>${vscode.l10n.t("The video file is stored with Git LFS and is not available for preview.")}</p>
		<a href="#" class="open-file-link">${vscode.l10n.t("Open file using VS Code's standard text/binary editor?")}</a>
	</div>
	<script src="${escapeAttribute(this.extensionResource('media', 'videoPreview.js'))}" nonce="${nonce}"></script>
</body>
</html>`;
	}

	private async getResourcePath(webviewEditor: vscode.WebviewPanel, resource: vscode.Uri, version: string): Promise<string | null> {
		if (await isGitLfsPointer(resource)) {
			logger.debug(`>>> Entering getResourcePath(webviewEditor=${webviewEditor},resource=${resource},version=${version})`);
			logger.debug(`<<< Exiting getResourcePath(webviewEditor=${webviewEditor},resource=${resource},version=${version})`);
			return null;
		}

		// Avoid adding cache busting if there is already a query string
		if (resource.query) {
			return webviewEditor.webview.asWebviewUri(resource).toString();
		}
		return webviewEditor.webview.asWebviewUri(resource).with({ query: `version=${version}` }).toString();
	}

	private extensionResource(...parts: string[]) {
		logger.debug(`>>> Entering extensionResource(parts=${parts})`);
		logger.debug(`<<< Exiting extensionResource(parts=${parts})`);
		return this._webviewEditor.webview.asWebviewUri(vscode.Uri.joinPath(this.extensionRoot, ...parts));
	}
}

export function registerVideoPreviewSupport(context: vscode.ExtensionContext, binarySizeStatusBarEntry: BinarySizeStatusBarEntry): vscode.Disposable {
	logger.debug(`>>> Entering registerVideoPreviewSupport(context=${context},binarySizeStatusBarEntry=${binarySizeStatusBarEntry})`);
	const provider = new VideoPreviewProvider(context.extensionUri, binarySizeStatusBarEntry);
	logger.debug(`<<< Exiting registerVideoPreviewSupport(context=${context},binarySizeStatusBarEntry=${binarySizeStatusBarEntry})`);
	return vscode.window.registerCustomEditorProvider(VideoPreviewProvider.viewType, provider, {
		supportsMultipleEditorsPerDocument: true,
		webviewOptions: {
			retainContextWhenHidden: true,
		}
	});
}
