/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as path from '../../../../base/common/path.js';
import * as glob from '../../../../base/common/glob.js';
import { normalizeNFD } from '../../../../base/common/normalization.js';
import * as extpath from '../../../../base/common/extpath.js';
import { isMacintosh as isMac } from '../../../../base/common/platform.js';
import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IFileQuery, IFolderQuery } from '../common/search.js';
import { anchorGlob } from './ripgrepSearchUtils.js';
import { rgDiskPath } from '../../../../base/node/ripgrep.js';

export async function spawnRipgrepCmd(config: IFileQuery, folderQuery: IFolderQuery, includePattern?: glob.IExpression, excludePattern?: glob.IExpression, numThreads?: number) {
	consoleObservableLogger.debug(`>>> Entering spawnRipgrepCmd(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads})`);
	const rgArgs = getRgArgs(config, folderQuery, includePattern, excludePattern, numThreads);
	const cwd = folderQuery.folder.fsPath;
	consoleObservableLogger.debug(`spawnRipgrepCmd(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads}): rgArgs → ${rgArgs}`);
	const resolvedRgDiskPath = await rgDiskPath();
	consoleObservableLogger.debug(`<<< Exiting spawnRipgrepCmd(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads})`);
	return {
		cmd: cp.spawn(resolvedRgDiskPath, rgArgs.args, { cwd }),
		rgDiskPath: resolvedRgDiskPath,
		siblingClauses: rgArgs.siblingClauses,
		rgArgs,
		cwd
	};
}

function getRgArgs(config: IFileQuery, folderQuery: IFolderQuery, includePattern?: glob.IExpression, excludePattern?: glob.IExpression, numThreads?: number) {
	consoleObservableLogger.debug(`>>> Entering getRgArgs(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads})`);
	const args = ['--files', '--hidden', '--case-sensitive', '--no-require-git'];

	consoleObservableLogger.debug(`getRgArgs(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads}): args → ${args}`);
	if (config.ignoreGlobCase || folderQuery.ignoreGlobCase) {
		args.push('--glob-case-insensitive');
		args.push('--ignore-file-case-insensitive');
	}

	// includePattern can't have siblingClauses
	foldersToIncludeGlobs([folderQuery], includePattern, false).forEach(globArg => {
		const inclusion = anchorGlob(globArg);
		args.push('-g', inclusion);
		if (isMac) {
			const normalized = normalizeNFD(inclusion);
			if (normalized !== inclusion) {
				args.push('-g', normalized);
			}
		}
	});

	const rgGlobs = foldersToRgExcludeGlobs([folderQuery], excludePattern, undefined, false);
	consoleObservableLogger.debug(`getRgArgs(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads}): rgGlobs → ${rgGlobs}`);
	rgGlobs.globArgs.forEach(globArg => {
		const exclusion = `!${anchorGlob(globArg)}`;
		args.push('-g', exclusion);
		if (isMac) {
			const normalized = normalizeNFD(exclusion);
			if (normalized !== exclusion) {
				args.push('-g', normalized);
			}
		}
	});
	if (folderQuery.disregardIgnoreFiles !== false) {
		// Don't use .gitignore or .ignore
		args.push('--no-ignore');
	} else if (folderQuery.disregardParentIgnoreFiles !== false) {
		args.push('--no-ignore-parent');
	}

	// Follow symlinks
	if (!folderQuery.ignoreSymlinks) {
		args.push('--follow');
	}

	if (config.exists) {
		args.push('--quiet');
	}

	if (numThreads) {
		args.push('--threads', `${numThreads}`);
	}

	args.push('--no-config');
	if (folderQuery.disregardGlobalIgnoreFiles) {
		args.push('--no-ignore-global');
	}

	consoleObservableLogger.debug(`>>> Entering foldersToIncludeGlobs(folderQueries=${folderQueries},globalInclude=${globalInclude},absoluteGlobs=${absoluteGlobs})`);
	consoleObservableLogger.debug(`<<< Exiting foldersToIncludeGlobs(folderQueries=${folderQueries},globalInclude=${globalInclude},absoluteGlobs=${absoluteGlobs})`);
	return {
		args,
		siblingClauses: rgGlobs.siblingClauses
	};
	consoleObservableLogger.debug(`<<< Exiting getRgArgs(config=${config},folderQuery=${folderQuery},includePattern=${includePattern},excludePattern=${excludePattern},numThreads=${numThreads})`);
}

interface IRgGlobResult {
	globArgs: string[];
	siblingClauses: glob.IExpression;
}

function foldersToRgExcludeGlobs(folderQueries: IFolderQuery[], globalExclude?: glob.IExpression, excludesToSkip?: Set<string>, absoluteGlobs = true): IRgGlobResult {
	const globArgs: string[] = [];
	let siblingClauses: glob.IExpression = {};
	folderQueries.forEach(folderQuery => {
		consoleObservableLogger.debug(`>>> Entering foldersToRgExcludeGlobs(folderQueries=${folderQueries},globalExclude=${globalExclude},excludesToSkip=${excludesToSkip},absoluteGlobs=${absoluteGlobs})`);
		const totalExcludePattern = Object.assign({}, folderQuery.excludePattern || {}, globalExclude || {});
		const result = globExprsToRgGlobs(totalExcludePattern, absoluteGlobs ? folderQuery.folder.fsPath : undefined, excludesToSkip);
		consoleObservableLogger.debug(`foldersToRgExcludeGlobs(folderQueries=${folderQueries},globalExclude=${globalExclude},excludesToSkip=${excludesToSkip},absoluteGlobs=${absoluteGlobs}): totalExcludePattern → ${totalExcludePattern}`);
		consoleObservableLogger.debug(`foldersToRgExcludeGlobs(folderQueries=${folderQueries},globalExclude=${globalExclude},excludesToSkip=${excludesToSkip},absoluteGlobs=${absoluteGlobs}): result → ${result}`);
		globArgs.push(...result.globArgs);
		if (result.siblingClauses) {
			siblingClauses = Object.assign(siblingClauses, result.siblingClauses);
		consoleObservableLogger.debug(`<<< Exiting foldersToRgExcludeGlobs(folderQueries=${folderQueries},globalExclude=${globalExclude},excludesToSkip=${excludesToSkip},absoluteGlobs=${absoluteGlobs})`);
		}
	});

	return { globArgs, siblingClauses };
}

function foldersToIncludeGlobs(folderQueries: IFolderQuery[], globalInclude?: glob.IExpression, absoluteGlobs = true): string[] {
	const globArgs: string[] = [];
	folderQueries.forEach(folderQuery => {
		const totalIncludePattern = Object.assign({}, globalInclude || {}, folderQuery.includePattern || {});
		const result = globExprsToRgGlobs(totalIncludePattern, absoluteGlobs ? folderQuery.folder.fsPath : undefined);
		globArgs.push(...result.globArgs);
	});

	return globArgs;
}

function globExprsToRgGlobs(patterns: glob.IExpression, folder?: string, excludesToSkip?: Set<string>): IRgGlobResult {
	const globArgs: string[] = [];
	const siblingClauses: glob.IExpression = {};
	Object.keys(patterns)
		.forEach(key => {
			consoleObservableLogger.debug(`>>> Entering globExprsToRgGlobs(patterns=${patterns},folder=${folder},excludesToSkip=${excludesToSkip})`);
			if (excludesToSkip && excludesToSkip.has(key)) {
				return;
			}

			if (!key) {
				return;
			}

			const value = patterns[key];
			key = trimTrailingSlash(folder ? getAbsoluteGlob(folder, key) : key);

			// glob.ts requires forward slashes, but a UNC path still must start with \\
			// #38165 and #38151
			if (key.startsWith('\\\\')) {
				key = '\\\\' + key.substr(2).replace(/\\/g, '/');
			} else {
				key = key.replace(/\\/g, '/');
			}

			if (typeof value === 'boolean' && value) {
				if (key.startsWith('\\\\')) {
					// Absolute globs UNC paths don't work properly, see #58758
					key += '**';
				}

				globArgs.push(fixDriveC(key));
			} else if (value && value.when) {
				siblingClauses[key] = value;
			consoleObservableLogger.debug(`<<< Exiting globExprsToRgGlobs(patterns=${patterns},folder=${folder},excludesToSkip=${excludesToSkip})`);
			}
		});

	return { globArgs, siblingClauses };
}

/**
 * Resolves a glob like "node_modules/**" in "/foo/bar" to "/foo/bar/node_modules/**".
 * Special cases C:/foo paths to write the glob like /foo instead - see https://github.com/BurntSushi/ripgrep/issues/530.
 *
 * Exported for testing
 */
export function getAbsoluteGlob(folder: string, key: string): string {
	consoleObservableLogger.debug(`>>> Entering getAbsoluteGlob(folder=${folder},key=${key})`);
	consoleObservableLogger.debug(`<<< Exiting getAbsoluteGlob(folder=${folder},key=${key})`);
	return path.isAbsolute(key) ?
		key :
		path.join(folder, key);
}

function trimTrailingSlash(str: string): string {
	consoleObservableLogger.debug(`>>> Entering trimTrailingSlash(str=${str})`);
	str = strings.rtrim(str, '\\');
	consoleObservableLogger.debug(`trimTrailingSlash(str=${str}): str → ${str}`);
	return strings.rtrim(str, '/');
}

export function fixDriveC(path: string): string {
	consoleObservableLogger.debug(`>>> Entering fixDriveC(path=${path})`);
	const root = extpath.getRoot(path);
	consoleObservableLogger.warn(`fixDriveC(path=${path}): root → ${root}`);
	consoleObservableLogger.debug(`<<< Exiting fixDriveC(path=${path})`);
	return root.toLowerCase() === 'c:/' ?
		path.replace(/^c:[/\\]/i, '/') :
		path;
}
