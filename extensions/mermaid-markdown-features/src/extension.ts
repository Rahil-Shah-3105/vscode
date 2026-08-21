/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import { registerChatSupport } from './chatOutputRenderer';
import { MermaidEditorManager } from './editorManager';
import { configSection, injectMermaidConfig } from './markdownMermaid/config';
import { extendMarkdownItWithMermaid } from './markdownMermaid/markdownIt';
import { MermaidCommandContext, MermaidWebviewManager } from './webviewManager';
import type MarkdownIt from 'markdown-it';
import logger from "./utils/logger.js";

export function activate(context: vscode.ExtensionContext) {
	logger.debug(`>>> Entering activate(context=${context})`);
	const webviewManager = new MermaidWebviewManager();

	logger.debug(`activate(context=${context}): webviewManager → ${webviewManager}`);
	const editorManager = new MermaidEditorManager(context.extensionUri, webviewManager);
	logger.debug(`activate(context=${context}): editorManager → ${editorManager}`);
	context.subscriptions.push(editorManager);

	// Register chat support
	context.subscriptions.push(registerChatSupport(context, webviewManager, editorManager));

	// Register commands
	context.subscriptions.push(
		vscode.commands.registerCommand('_mermaid-markdown.resetPanZoom', (ctx?: { mermaidWebviewId?: string }) => {
			webviewManager.resetPanZoom(ctx?.mermaidWebviewId);
		})
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('_mermaid-markdown.copySource', (ctx?: MermaidCommandContext) => {
			if (typeof ctx?.mermaidSource === 'string') {
				void vscode.env.clipboard.writeText(ctx.mermaidSource);
				return;
			}

			const webviewInfo = ctx?.mermaidWebviewId ? webviewManager.getWebview(ctx.mermaidWebviewId) : webviewManager.activeWebview;
			if (webviewInfo) {
				void vscode.env.clipboard.writeText(webviewInfo.mermaidSource);
			}
		})
	);

	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
		if (e.affectsConfiguration(`${configSection}.languages`)) {
			void vscode.commands.executeCommand('markdown.api.reloadPlugins');
		}
		if (e.affectsConfiguration(configSection) || e.affectsConfiguration('workbench.colorTheme')) {
			void vscode.commands.executeCommand('markdown.preview.refresh');
		}
	}));

	return {
		extendMarkdownIt(md: MarkdownIt) {
			logger.debug(`>>> Entering extendMarkdownIt(md=${md})`);
			extendMarkdownItWithMermaid(md, {
				languageIds: () => vscode.workspace.getConfiguration(configSection).get<readonly string[]>('languages', ['mermaid'])
			});
			md.use(injectMermaidConfig);
			logger.debug(`<<< Exiting extendMarkdownIt(md=${md})`);
			return md;
		}
	};
}
