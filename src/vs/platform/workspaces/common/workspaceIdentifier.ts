consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hash } from '../../../base/common/hash.js';
import { URI } from '../../../base/common/uri.js';
import { ISingleFolderWorkspaceIdentifier, IWorkspaceIdentifier } from '../../workspace/common/workspace.js';

// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
// NOTE: DO NOT CHANGE. IDENTIFIERS HAVE TO REMAIN STABLE
// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

export function getWorkspaceIdentifier(workspaceUri: URI): IWorkspaceIdentifier {
	consoleObservableLogger.debug(`>>> Entering getWorkspaceIdentifier(workspaceUri=${workspaceUri})`);
	consoleObservableLogger.debug(`<<< Exiting getWorkspaceIdentifier(workspaceUri=${workspaceUri})`);
	return {
		id: getWorkspaceId(workspaceUri),
		configPath: workspaceUri
	};
}

// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
// NOTE: DO NOT CHANGE. IDENTIFIERS HAVE TO REMAIN STABLE
// !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

export function getSingleFolderWorkspaceIdentifier(folderUri: URI): ISingleFolderWorkspaceIdentifier {
	consoleObservableLogger.debug(`>>> Entering getSingleFolderWorkspaceIdentifier(folderUri=${folderUri})`);
	consoleObservableLogger.debug(`<<< Exiting getSingleFolderWorkspaceIdentifier(folderUri=${folderUri})`);
	return {
		id: getWorkspaceId(folderUri),
		uri: folderUri
	};
}

function getWorkspaceId(uri: URI): string {
	consoleObservableLogger.debug(`>>> Entering getWorkspaceId(uri=${uri})`);
	consoleObservableLogger.debug(`<<< Exiting getWorkspaceId(uri=${uri})`);
	return hash(uri.toString()).toString(16);
}
