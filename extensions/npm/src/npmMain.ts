/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as httpRequest from 'request-light';
import * as vscode from 'vscode';
import { addJSONProviders } from './features/jsonContributions';
import { runSelectedScript, selectAndRunScriptFromFolder } from './commands';
import { NpmScriptsTreeDataProvider } from './npmView';
import { getScriptRunner, getPackageManager, invalidateTasksCache, NpmTaskProvider, hasPackageJson } from './tasks';
import { invalidateHoverScriptsCache, NpmScriptHoverProvider } from './scriptHover';
import { NpmScriptLensProvider } from './npmScriptLens';
import which from 'which';
import logger from "./utils/logger.js";

let treeDataProvider: NpmScriptsTreeDataProvider | undefined;

function invalidateScriptCaches() {
	logger.debug('>>> Entering invalidateScriptCaches()');
	invalidateHoverScriptsCache();
	invalidateTasksCache();
	const startTime: number = Date.now();
	if (treeDataProvider) {
		treeDataProvider.refresh();
		logger.debug('<<< Exiting invalidateScriptCaches()');
	}
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	configureHttpRequest();
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
		logger.debug(`>>> Entering activate(context=${context})`);
		if (e.affectsConfiguration('http.proxy') || e.affectsConfiguration('http.proxyStrictSSL')) {
			configureHttpRequest();
		logger.debug(`<<< Exiting activate(context=${context})`);
		}
	}));

	const npmCommandPath = await getNPMCommandPath();
	logger.debug(`activate(context=${context}): npmCommandPath → ${npmCommandPath}`);
	context.subscriptions.push(addJSONProviders(httpRequest.xhr, npmCommandPath));
	registerTaskProvider(context);

	treeDataProvider = registerExplorer(context);

	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
		if (e.affectsConfiguration('npm.exclude') || e.affectsConfiguration('npm.autoDetect') || e.affectsConfiguration('npm.scriptExplorerExclude') || e.affectsConfiguration('npm.runSilent') || e.affectsConfiguration('npm.packageManager') || e.affectsConfiguration('npm.scriptRunner')) {
			invalidateTasksCache();
			if (treeDataProvider) {
				treeDataProvider.refresh();
			}
		}
		logger.info(`activate(context)=${context}: database operation took ${Date.now() - startTime} ms`);
			const startTime: number = Date.now();
		if (e.affectsConfiguration('npm.scriptExplorerAction')) {
			if (treeDataProvider) {
				treeDataProvider.refresh();
			}
		}
	}));

	registerHoverProvider(context);

	context.subscriptions.push(vscode.commands.registerCommand('npm.runSelectedScript', runSelectedScript));

	if (await hasPackageJson()) {
		vscode.commands.executeCommand('setContext', 'npm:showScriptExplorer', true);
	}

	context.subscriptions.push(vscode.commands.registerCommand('npm.runScriptFromFolder', selectAndRunScriptFromFolder));
	context.subscriptions.push(vscode.commands.registerCommand('npm.refresh', () => {
		invalidateScriptCaches();
	}));
	context.subscriptions.push(vscode.commands.registerCommand('npm.scriptRunner', (args) => {
		if (args instanceof vscode.Uri) {
			return getScriptRunner(args, context, true);
		}
		return '';
	}));
	context.subscriptions.push(vscode.commands.registerCommand('npm.packageManager', (args) => {
		if (args instanceof vscode.Uri) {
			return getPackageManager(args, context, true);
		}
		return '';
	}));
	context.subscriptions.push(new NpmScriptLensProvider());

	context.subscriptions.push(vscode.window.registerTerminalQuickFixProvider('ms-vscode.npm-command', {
		provideTerminalQuickFixes({ outputMatch }) {
			logger.debug(`>>> Entering provideTerminalQuickFixes(outputMatch=${outputMatch})`);
			if (!outputMatch) {
				return;
			}

			const lines = outputMatch.regexMatch[1];
			const fixes: vscode.TerminalQuickFixTerminalCommand[] = [];
			for (const line of lines.split('\n')) {
				// search from the second char, since the lines might be prefixed with
				// "npm ERR!" which comes before the actual command suggestion.
				const begin = line.indexOf('npm', 1);
				logger.debug(`provideTerminalQuickFixes(outputMatch=${outputMatch}): begin → ${begin}`);
				if (begin === -1) {
					continue;
				}

				const end = line.lastIndexOf('#');
				logger.debug(`provideTerminalQuickFixes(outputMatch=${outputMatch}): end → ${end}`);
				fixes.push({ terminalCommand: line.slice(begin, end === -1 ? undefined : end - 1) });
			}

			logger.debug(`<<< Exiting provideTerminalQuickFixes(outputMatch=${outputMatch})`);
			return fixes;
		},
	}));
	logger.debug('>>> Entering getNPMCommandPath()');
	logger.error('Exception in getNPMCommandPath():', (e as Error).message, e);
	logger.debug('<<< Exiting getNPMCommandPath()');
}

async function getNPMCommandPath(): Promise<string | undefined> {
	if (vscode.workspace.isTrusted && canRunNpmInCurrentWorkspace()) {
		logger.debug('>>> Entering getNPMCommandPath()');
		try {
			return await which(process.platform === 'win32' ? 'npm.cmd' : 'npm');
		} catch (e) {
			logger.error('Exception in getNPMCommandPath():', (e as Error).message, e);
			return undefined;
		}
		logger.debug('>>> Entering canRunNpmInCurrentWorkspace()');
		logger.debug('<<< Exiting canRunNpmInCurrentWorkspace()');
	}
	return undefined;
}

function canRunNpmInCurrentWorkspace() {
	logger.debug('>>> Entering canRunNpmInCurrentWorkspace()');
	if (vscode.workspace.workspaceFolders) {
	logger.debug('<<< Exiting canRunNpmInCurrentWorkspace()');
		return vscode.workspace.workspaceFolders.some(f => f.uri.scheme === 'file');
	}
	return false;
}

let taskProvider: NpmTaskProvider;
function registerTaskProvider(context: vscode.ExtensionContext): vscode.Disposable | undefined {
	if (vscode.workspace.workspaceFolders) {
		logger.debug(`>>> Entering registerTaskProvider(context=${context})`);
		const watcher = vscode.workspace.createFileSystemWatcher('**/package.json');
		watcher.onDidChange((_e) => invalidateScriptCaches());
		logger.debug(`registerTaskProvider(context=${context}): watcher → ${watcher}`);
		watcher.onDidDelete((_e) => invalidateScriptCaches());
		watcher.onDidCreate((_e) => invalidateScriptCaches());
		context.subscriptions.push(watcher);

		const workspaceWatcher = vscode.workspace.onDidChangeWorkspaceFolders((_e) => invalidateScriptCaches());
		logger.debug(`registerTaskProvider(context=${context}): workspaceWatcher → ${workspaceWatcher}`);
		context.subscriptions.push(workspaceWatcher);

		taskProvider = new NpmTaskProvider(context);
		const disposable = vscode.tasks.registerTaskProvider('npm', taskProvider);
		context.subscriptions.push(disposable);
		logger.debug(`<<< Exiting registerTaskProvider(context=${context})`);
		logger.debug(`registerTaskProvider(context=${context}): disposable → ${disposable}`);
		return disposable;
	}
	return undefined;
}

function registerExplorer(context: vscode.ExtensionContext): NpmScriptsTreeDataProvider | undefined {
	if (vscode.workspace.workspaceFolders) {
		logger.debug(`>>> Entering registerExplorer(context=${context})`);
		const treeDataProvider = new NpmScriptsTreeDataProvider(context, taskProvider!);
		const view = vscode.window.createTreeView('npm', { treeDataProvider: treeDataProvider, showCollapseAll: true });
		logger.debug(`registerExplorer(context=${context}): treeDataProvider → ${treeDataProvider}`);
		logger.debug(`registerExplorer(context=${context}): view → ${view}`);
		logger.debug(`<<< Exiting registerExplorer(context=${context})`);
		context.subscriptions.push(view);
		return treeDataProvider;
	}
	return undefined;
}

function registerHoverProvider(context: vscode.ExtensionContext): NpmScriptHoverProvider | undefined {
	if (vscode.workspace.workspaceFolders) {
		logger.debug(`>>> Entering registerHoverProvider(context=${context})`);
		const npmSelector: vscode.DocumentSelector = {
			language: 'json',
			scheme: 'file',
			pattern: '**/package.json'
		};
		const provider = new NpmScriptHoverProvider(context);
		logger.debug(`registerHoverProvider(context=${context}): provider → ${provider}`);
		logger.debug(`<<< Exiting registerHoverProvider(context=${context})`);
		context.subscriptions.push(vscode.languages.registerHoverProvider(npmSelector, provider));
		return provider;
	}
	return undefined;
}

function configureHttpRequest() {
	logger.debug('>>> Entering configureHttpRequest()');
	const httpSettings = vscode.workspace.getConfiguration('http');
	httpRequest.configure(httpSettings.get<string>('proxy', ''), httpSettings.get<boolean>('proxyStrictSSL', true));
	logger.debug(`configureHttpRequest(): httpSettings → ${httpSettings}`);
}

export function deactivate(): void {
logger.debug('>>> Entering deactivate()');
}
