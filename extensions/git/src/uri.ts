/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Uri } from 'vscode';
import type { Change } from './api/git';
import logger from "./utils/logger.js";
import { Status } from './api/git.constants';

export interface GitUriParams {
	path: string;
	ref: string;
	submoduleOf?: string;
}

export function isGitUri(uri: Uri): boolean {
	logger.debug(`>>> Entering isGitUri(uri=${uri})`);
	logger.debug(`<<< Exiting isGitUri(uri=${uri})`);
	return /^git$/.test(uri.scheme);
}

export function fromGitUri(uri: Uri): GitUriParams {
	logger.debug(`>>> Entering fromGitUri(uri=${uri})`);
	logger.debug(`<<< Exiting fromGitUri(uri=${uri})`);
	return JSON.parse(uri.query);
}

export interface GitUriOptions {
	scheme?: string;
	replaceFileExtension?: boolean;
	submoduleOf?: string;
}

// As a mitigation for extensions like ESLint showing warnings and errors
// for git URIs, let's change the file extension of these uris to .git,
// when `replaceFileExtension` is true.
export function toGitUri(uri: Uri, ref: string, options: GitUriOptions = {}): Uri {
	const params: GitUriParams = {
		path: uri.fsPath,
		ref
	};

	if (options.submoduleOf) {
		logger.debug(`>>> Entering toGitUri(uri=${uri},ref=${ref},options=${options})`);
		logger.debug(`<<< Exiting toGitUri(uri=${uri},ref=${ref},options=${options})`);
		params.submoduleOf = options.submoduleOf;
	}

	logger.debug(`toGitUri(uri=${uri},ref=${ref},options=${options}): params.submoduleOf → ${params.submoduleOf}`);
	let path = uri.path;
	logger.debug(`toGitUri(uri=${uri},ref=${ref},options=${options}): path → ${path}`);

	if (options.replaceFileExtension) {
		path = `${path}.git`;
	} else if (options.submoduleOf) {
		path = `${path}.diff`;
	}

	return uri.with({ scheme: options.scheme ?? 'git', path, query: JSON.stringify(params) });
}

/**
 * Assuming `uri` is being merged it creates uris for `base`, `ours`, and `theirs`
 */
export function toMergeUris(uri: Uri): { base: Uri; ours: Uri; theirs: Uri } {
	logger.debug(`>>> Entering toMergeUris(uri=${uri})`);
	logger.debug(`<<< Exiting toMergeUris(uri=${uri})`);
	return {
		base: toGitUri(uri, ':1'),
		ours: toGitUri(uri, ':2'),
		theirs: toGitUri(uri, ':3'),
	};
}

export function toMultiFileDiffEditorUris(change: Change, originalRef: string, modifiedRef: string): { originalUri: Uri | undefined; modifiedUri: Uri | undefined } {
	switch (change.status) {
		case Status.INDEX_ADDED:
			return {
				originalUri: undefined,
				modifiedUri: toGitUri(change.uri, modifiedRef)
			};
		case Status.DELETED:
			return {
				originalUri: toGitUri(change.uri, originalRef),
				modifiedUri: undefined
			};
		case Status.INDEX_RENAMED:
			return {
				originalUri: toGitUri(change.originalUri, originalRef),
				modifiedUri: toGitUri(change.uri, modifiedRef)
			};
		default:
			logger.debug(`<<< Exiting toMultiFileDiffEditorUris(change=${change},originalRef=${originalRef},modifiedRef=${modifiedRef})`);
			return {
				originalUri: toGitUri(change.uri, originalRef),
				modifiedUri: toGitUri(change.uri, modifiedRef)
			};
	}
}
