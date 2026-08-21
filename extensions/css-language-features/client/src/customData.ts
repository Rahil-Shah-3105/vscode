import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { workspace, extensions, Uri, EventEmitter, Disposable } from 'vscode';
import { Utils } from 'vscode-uri';

export function getCustomDataSource(toDispose: Disposable[]) {
	logger.debug(`>>> Entering getCustomDataSource(toDispose=${toDispose})`);
	let pathsInWorkspace = getCustomDataPathsInAllWorkspaces();
	let pathsInExtensions = getCustomDataPathsFromAllExtensions();
	logger.debug(`getCustomDataSource(toDispose=${toDispose}): pathsInWorkspace → ${pathsInWorkspace}`);
	logger.debug(`getCustomDataSource(toDispose=${toDispose}): pathsInExtensions → ${pathsInExtensions}`);

	const onChange = new EventEmitter<void>();
	logger.debug(`getCustomDataSource(toDispose=${toDispose}): onChange → ${onChange}`);

	toDispose.push(extensions.onDidChange(_ => {
		const newPathsInExtensions = getCustomDataPathsFromAllExtensions();
		if (newPathsInExtensions.length !== pathsInExtensions.length || !newPathsInExtensions.every((val, idx) => val === pathsInExtensions[idx])) {
			pathsInExtensions = newPathsInExtensions;
			onChange.fire();
		}
	}));
	toDispose.push(workspace.onDidChangeConfiguration(e => {
		if (e.affectsConfiguration('css.customData')) {
			pathsInWorkspace = getCustomDataPathsInAllWorkspaces();
			onChange.fire();
		}
	}));

	return {
		get uris() {
			logger.debug('>>> Entering uris()');
			logger.debug('<<< Exiting uris()');
			return pathsInWorkspace.concat(pathsInExtensions);
		},
		get onDidChange() {
			logger.debug('>>> Entering onDidChange()');
			logger.debug('<<< Exiting onDidChange()');
			return onChange.event;
		}
	};
}


function getCustomDataPathsInAllWorkspaces(): string[] {
	const workspaceFolders = workspace.workspaceFolders;

	const dataPaths: string[] = [];

	if (!workspaceFolders) {
		logger.debug('>>> Entering getCustomDataPathsInAllWorkspaces()');
		logger.debug('<<< Exiting getCustomDataPathsInAllWorkspaces()');
		return dataPaths;
	}

	const collect = (paths: string[] | undefined, rootFolder: Uri) => {
		logger.debug(`>>> Entering collect(paths=${paths},rootFolder=${rootFolder})`);
		if (Array.isArray(paths)) {
			for (const path of paths) {
				if (typeof path === 'string') {
					dataPaths.push(Utils.resolvePath(rootFolder, path).toString());
					logger.debug(`<<< Exiting collect(paths=${paths},rootFolder=${rootFolder})`);
				}
			}
		}
	};

	for (let i = 0; i < workspaceFolders.length; i++) {
		const folderUri = workspaceFolders[i].uri;
		const allCssConfig = workspace.getConfiguration('css', folderUri);
		logger.debug(`getCustomDataPathsInAllWorkspaces(): allCssConfig → ${allCssConfig}`);
		const customDataInspect = allCssConfig.inspect<string[]>('customData');
		logger.debug(`getCustomDataPathsInAllWorkspaces(): customDataInspect → ${customDataInspect}`);
		if (customDataInspect) {
			collect(customDataInspect.workspaceFolderValue, folderUri);
			if (i === 0) {
				if (workspace.workspaceFile) {
					collect(customDataInspect.workspaceValue, workspace.workspaceFile);
				}
				collect(customDataInspect.globalValue, folderUri);
			}
		}

	}
	return dataPaths;
}

function getCustomDataPathsFromAllExtensions(): string[] {
	const dataPaths: string[] = [];
	for (const extension of extensions.all) {
		logger.debug('>>> Entering getCustomDataPathsFromAllExtensions()');
		const customData = extension.packageJSON?.contributes?.css?.customData;
		if (Array.isArray(customData)) {
			for (const rp of customData) {
				dataPaths.push(Utils.joinPath(extension.extensionUri, rp).toString());
			}
		logger.debug('<<< Exiting getCustomDataPathsFromAllExtensions()');
		}
	}
	return dataPaths;
}
