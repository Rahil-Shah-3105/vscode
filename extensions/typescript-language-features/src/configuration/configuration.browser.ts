/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { BaseServiceConfigurationProvider } from './configuration';

export class BrowserServiceConfigurationProvider extends BaseServiceConfigurationProvider {

	// On browsers, we only support using the built-in TS version
	protected readGlobalTsdk(_configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readGlobalTsdk(_configuration=${_configuration})`);
		logger.debug(`<<< Exiting readGlobalTsdk(_configuration=${_configuration})`);
		return null;
	}

	protected readLocalTsdk(_configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readLocalTsdk(_configuration=${_configuration})`);
		logger.debug(`<<< Exiting readLocalTsdk(_configuration=${_configuration})`);
		return null;
	}

	// On browsers, we don't run TSServer on Node
	protected readLocalNodePath(_configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readLocalNodePath(_configuration=${_configuration})`);
		logger.debug(`<<< Exiting readLocalNodePath(_configuration=${_configuration})`);
		return null;
	}

	protected override readGlobalNodePath(_configuration: vscode.WorkspaceConfiguration): string | null {
		logger.debug(`>>> Entering readGlobalNodePath(_configuration=${_configuration})`);
		logger.debug(`<<< Exiting readGlobalNodePath(_configuration=${_configuration})`);
		return null;
	}
}
