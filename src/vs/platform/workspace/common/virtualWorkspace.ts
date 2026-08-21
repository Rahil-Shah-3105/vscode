consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../base/common/network.js';
import { URI } from '../../../base/common/uri.js';
import { IWorkspace } from './workspace.js';

export function isVirtualResource(resource: URI) {
	consoleObservableLogger.debug(`>>> Entering isVirtualResource(resource=${resource})`);
	return resource.scheme !== Schemas.file && resource.scheme !== Schemas.vscodeRemote;
}

export function getVirtualWorkspaceLocation(workspace: IWorkspace): { scheme: string; authority: string } | undefined {
	if (workspace.folders.length) {
		consoleObservableLogger.debug(`>>> Entering getVirtualWorkspaceLocation(workspace=${workspace})`);
		consoleObservableLogger.debug(`<<< Exiting getVirtualWorkspaceLocation(workspace=${workspace})`);
		return workspace.folders.every(f => isVirtualResource(f.uri)) ? workspace.folders[0].uri : undefined;
	} else if (workspace.configuration && isVirtualResource(workspace.configuration)) {
		return workspace.configuration;
	}
	return undefined;
}

export function getVirtualWorkspaceScheme(workspace: IWorkspace): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getVirtualWorkspaceScheme(workspace=${workspace})`);
	consoleObservableLogger.debug(`<<< Exiting getVirtualWorkspaceScheme(workspace=${workspace})`);
	return getVirtualWorkspaceLocation(workspace)?.scheme;
}

export function getVirtualWorkspaceAuthority(workspace: IWorkspace): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getVirtualWorkspaceAuthority(workspace=${workspace})`);
	consoleObservableLogger.debug(`<<< Exiting getVirtualWorkspaceAuthority(workspace=${workspace})`);
	return getVirtualWorkspaceLocation(workspace)?.authority;
}

export function isVirtualWorkspace(workspace: IWorkspace): boolean {
	consoleObservableLogger.debug(`>>> Entering isVirtualWorkspace(workspace=${workspace})`);
	consoleObservableLogger.debug(`<<< Exiting isVirtualWorkspace(workspace=${workspace})`);
	return getVirtualWorkspaceLocation(workspace) !== undefined;
}
