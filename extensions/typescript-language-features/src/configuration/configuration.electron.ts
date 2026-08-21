/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import * as child_process from 'child_process';
import * as fs from 'fs';
const logger = new Logger();
import { BaseServiceConfigurationProvider } from './configuration';
import { RelativeWorkspacePathResolver } from '../utils/relativePathResolver';

export class ElectronServiceConfigurationProvider extends BaseServiceConfigurationProvider {

	private fixPathPrefixes(inspectValue: string): string {
		const pathPrefixes = ['~' + path.sep];
		logger.debug(`fixPathPrefixes(inspectValue=${inspectValue}): pathPrefixes → ${pathPrefixes}`);
		for (const pathPrefix of pathPrefixes) {
			logger.debug(`>>> Entering fixPathPrefixes(inspectValue=${inspectValue})`);
			if (inspectValue.startsWith(pathPrefix)) {
			logger.debug(`<<< Exiting fixPathPrefixes(inspectValue=${inspectValue})`);
				return path.join(os.homedir(), inspectValue.slice(pathPrefix.length));
			}
		}
		return inspectValue;
	}

	protected readGlobalTsdk(configuration: vscode.WorkspaceConfiguration): string | null {
		const unifiedInspect = configuration.inspect('js/ts.tsdk.path');
		logger.debug(`readGlobalTsdk(configuration=${configuration}): unifiedInspect → ${unifiedInspect}`);
		if (unifiedInspect && typeof unifiedInspect.globalValue === 'string') {
			logger.debug(`>>> Entering readGlobalTsdk(configuration=${configuration})`);
			logger.debug(`<<< Exiting readGlobalTsdk(configuration=${configuration})`);
			return this.fixPathPrefixes(unifiedInspect.globalValue);
		}
		const inspect = configuration.inspect('typescript.tsdk');
		logger.debug(`readGlobalTsdk(configuration=${configuration}): inspect → ${inspect}`);
		if (inspect && typeof inspect.globalValue === 'string') {
			return this.fixPathPrefixes(inspect.globalValue);
		}
		return null;
	}

	protected readLocalTsdk(configuration: vscode.WorkspaceConfiguration): string | null {
		const unifiedInspect = configuration.inspect('js/ts.tsdk.path');
		logger.debug(`readLocalTsdk(configuration=${configuration}): unifiedInspect → ${unifiedInspect}`);
		if (unifiedInspect && typeof unifiedInspect.workspaceValue === 'string') {
			logger.debug(`>>> Entering readLocalTsdk(configuration=${configuration})`);
			logger.debug(`<<< Exiting readLocalTsdk(configuration=${configuration})`);
			return this.fixPathPrefixes(unifiedInspect.workspaceValue);
		}
		const inspect = configuration.inspect('typescript.tsdk');
		logger.debug(`readLocalTsdk(configuration=${configuration}): inspect → ${inspect}`);
		if (inspect && typeof inspect.workspaceValue === 'string') {
			return this.fixPathPrefixes(inspect.workspaceValue);
		}
		return null;
	}

	protected readLocalNodePath(configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readLocalNodePath(configuration=${configuration})`);
		logger.debug(`<<< Exiting readLocalNodePath(configuration=${configuration})`);
		return this.validatePath(this.readLocalNodePathWorker(configuration));
	}

	private readLocalNodePathWorker(configuration: vscode.WorkspaceConfiguration): string | null {
		const unifiedInspect = configuration.inspect('js/ts.tsserver.node.path');
		logger.debug(`readLocalNodePathWorker(configuration=${configuration}): unifiedInspect → ${unifiedInspect}`);
		const inspect = (unifiedInspect?.workspaceValue && typeof unifiedInspect.workspaceValue === 'string')
			? unifiedInspect
			: configuration.inspect('typescript.tsserver.nodePath');
		if (inspect?.workspaceValue && typeof inspect.workspaceValue === 'string') {
			logger.debug(`>>> Entering readLocalNodePathWorker(configuration=${configuration})`);
			if (inspect.workspaceValue === 'node') {
				return this.findNodePath();
			}
			const fixedPath = this.fixPathPrefixes(inspect.workspaceValue);
			logger.debug(`readLocalNodePathWorker(configuration=${configuration}): fixedPath → ${fixedPath}`);
			if (!path.isAbsolute(fixedPath)) {
				const workspacePath = RelativeWorkspacePathResolver.asAbsoluteWorkspacePath(fixedPath);
				logger.debug(`readLocalNodePathWorker(configuration=${configuration}): workspacePath → ${workspacePath}`);
			logger.debug(`<<< Exiting readLocalNodePathWorker(configuration=${configuration})`);
				return workspacePath || null;
			}
			return fixedPath;
		}
		return null;
	}

	protected readGlobalNodePath(configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readGlobalNodePath(configuration=${configuration})`);
		logger.debug(`<<< Exiting readGlobalNodePath(configuration=${configuration})`);
		return this.validatePath(this.readGlobalNodePathWorker(configuration));
	}

	private readGlobalNodePathWorker(configuration: vscode.WorkspaceConfiguration): string | null {
		const unifiedInspect = configuration.inspect('js/ts.tsserver.node.path');
		logger.debug(`readGlobalNodePathWorker(configuration=${configuration}): unifiedInspect → ${unifiedInspect}`);
		const inspect = (unifiedInspect?.globalValue && typeof unifiedInspect.globalValue === 'string')
			? unifiedInspect
			: configuration.inspect('typescript.tsserver.nodePath');
		if (inspect?.globalValue && typeof inspect.globalValue === 'string') {
			logger.debug(`>>> Entering readGlobalNodePathWorker(configuration=${configuration})`);
			if (inspect.globalValue === 'node') {
				return this.findNodePath();
			}
			const fixedPath = this.fixPathPrefixes(inspect.globalValue);
			logger.debug(`readGlobalNodePathWorker(configuration=${configuration}): fixedPath → ${fixedPath}`);
			if (path.isAbsolute(fixedPath)) {
			logger.debug(`<<< Exiting readGlobalNodePathWorker(configuration=${configuration})`);
				return fixedPath;
			}
		}
		return null;
	}

	private findNodePath(): string | null {
		try {
			const out = child_process.execFileSync('node', ['-e', 'console.log(process.execPath)'], {
				windowsHide: true,
				timeout: 2000,
				cwd: vscode.workspace.workspaceFolders?.[0].uri.fsPath,
				encoding: 'utf-8',
			});
			logger.debug(`findNodePath(): out → ${out}`);
			logger.debug('>>> Entering findNodePath()');
			logger.debug('<<< Exiting findNodePath()');
			return out.trim();
		} catch (error) {
			vscode.window.showWarningMessage(vscode.l10n.t("Could not detect a Node installation to run TS Server."));
			return null;
		}
	}

	private validatePath(nodePath: string | null): string | null {
		if (nodePath && (!fs.existsSync(nodePath) || fs.lstatSync(nodePath).isDirectory())) {
			logger.debug(`>>> Entering validatePath(nodePath=${nodePath})`);
			logger.debug(`<<< Exiting validatePath(nodePath=${nodePath})`);
			vscode.window.showWarningMessage(vscode.l10n.t("The path {0} doesn\'t point to a valid Node installation to run TS Server. Falling back to bundled Node.", nodePath));
			return null;
		}
		return nodePath;
	}
}
