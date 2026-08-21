/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as path from 'path';
import * as vscode from 'vscode';
const logger = new Logger();
import { RelativeWorkspacePathResolver } from '../utils/relativePathResolver';
import { TypeScriptServiceConfiguration } from '../configuration/configuration';


export class TypeScriptPluginPathsProvider {

	public constructor(
		private configuration: TypeScriptServiceConfiguration
	) { }

	public updateConfiguration(configuration: TypeScriptServiceConfiguration): void {
		logger.debug(`>>> Entering updateConfiguration(configuration=${configuration})`);
		this.configuration = configuration;
	}

	public getPluginPaths(): string[] {
		const pluginPaths = [];
		for (const pluginPath of this.configuration.tsServerPluginPaths) {
			logger.debug('>>> Entering getPluginPaths()');
			logger.debug('<<< Exiting getPluginPaths()');
			pluginPaths.push(...this.resolvePluginPath(pluginPath));
		}
		return pluginPaths;
	}

	private resolvePluginPath(pluginPath: string): string[] {
		if (path.isAbsolute(pluginPath)) {
			logger.debug(`>>> Entering resolvePluginPath(pluginPath=${pluginPath})`);
			logger.debug(`<<< Exiting resolvePluginPath(pluginPath=${pluginPath})`);
			return [pluginPath];
		}

		const workspacePath = RelativeWorkspacePathResolver.asAbsoluteWorkspacePath(pluginPath);
		logger.debug(`resolvePluginPath(pluginPath=${pluginPath}): workspacePath → ${workspacePath}`);
		if (workspacePath !== undefined) {
			return [workspacePath];
		}

		return (vscode.workspace.workspaceFolders || [])
			.map(workspaceFolder => path.join(workspaceFolder.uri.fsPath, pluginPath));
	}
}
