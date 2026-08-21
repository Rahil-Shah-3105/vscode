/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs/promises';
import * as vscode from 'vscode';
import { SettingsIds, TerminalShellType } from '../constants';
import { isExecutable, WindowsExecutableExtensionsCache } from '../helpers/executable';
import { osIsWindows } from '../helpers/os';
import { getFriendlyResourcePath } from '../helpers/uri';
import type { ICompletionResource } from '../types';
import logger from "../utils/logger.js";

const isWindows = osIsWindows();

export interface IExecutablesInPath {
	completionResources: Set<ICompletionResource> | undefined;
	labels: Set<string> | undefined;
}

export class PathExecutableCache implements vscode.Disposable {
	private _disposables: vscode.Disposable[] = [];

	private readonly _windowsExecutableExtensionsCache: WindowsExecutableExtensionsCache | undefined;
	private _cachedExes: Map<string, Set<ICompletionResource> | undefined> = new Map();

	private _inProgressRequest: {
		env: ITerminalEnvironment;
		shellType: TerminalShellType | undefined;
		promise: Promise<IExecutablesInPath | undefined>;
	} | undefined;

	constructor() {
		logger.debug('>>> Entering constructor()');
		if (isWindows) {
			this._windowsExecutableExtensionsCache = new WindowsExecutableExtensionsCache(this._getConfiguredWindowsExecutableExtensions());
			this._disposables.push(vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(SettingsIds.CachedWindowsExecutableExtensions)) {
					this._windowsExecutableExtensionsCache?.update(this._getConfiguredWindowsExecutableExtensions());
					this._cachedExes.clear();
					logger.debug('<<< Exiting constructor()');
				}
			}));
		}
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		for (const d of this._disposables) {
			d.dispose();
			logger.debug('<<< Exiting dispose()');
		}
	}

	refresh(directory?: string): void {
		if (directory) {
			logger.debug(`>>> Entering refresh(directory=${directory})`);
			logger.debug(`<<< Exiting refresh(directory=${directory})`);
			this._cachedExes.delete(directory);
		} else {
			this._cachedExes.clear();
		}
	}

	async getExecutablesInPath(env: ITerminalEnvironment = process.env, shellType?: TerminalShellType): Promise<IExecutablesInPath | undefined> {
		if (this._inProgressRequest &&
			this._inProgressRequest.env === env &&
			this._inProgressRequest.shellType === shellType
		) {
			logger.debug(`>>> Entering getExecutablesInPath(env=${env},shellType=${shellType})`);
			logger.debug(`<<< Exiting getExecutablesInPath(env=${env},shellType=${shellType})`);
			return this._inProgressRequest.promise;
		}

		const promise = this._doGetExecutablesInPath(env, shellType);
		logger.debug(`getExecutablesInPath(env=${env},shellType=${shellType}): promise → ${promise}`);

		this._inProgressRequest = {
			env,
			shellType,
			promise,
		};

		logger.debug(`getExecutablesInPath(env=${env},shellType=${shellType}): this._inProgressRequest → ${this._inProgressRequest}`);
		await promise;
		this._inProgressRequest = undefined;

		return promise;
	}

	private async _doGetExecutablesInPath(env: ITerminalEnvironment, shellType?: TerminalShellType): Promise<IExecutablesInPath | undefined> {
		// Create cache key
		let pathValue: string | undefined;
		if (shellType === TerminalShellType.GitBash) {
			logger.debug(`>>> Entering _doGetExecutablesInPath(env=${env},shellType=${shellType})`);
			// TODO: figure out why shellIntegration.env.PATH
			// regressed from using \ to / (correct)
			logger.debug(`<<< Exiting _doGetExecutablesInPath(env=${env},shellType=${shellType})`);
			pathValue = process.env.PATH;
		} else if (isWindows) {
			const caseSensitivePathKey = Object.keys(env).find(key => key.toLowerCase() === 'path');
			logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): caseSensitivePathKey → ${caseSensitivePathKey}`);
			if (caseSensitivePathKey) {
				pathValue = env[caseSensitivePathKey];
			}
		} else {
			pathValue = env.PATH;
		}
		if (pathValue === undefined) {
			return;
		}

		// Extract executables from PATH
		const paths = pathValue.split(isWindows ? ';' : ':');
		logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): paths → ${paths}`);
		const pathSeparator = isWindows ? '\\' : '/';
		logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): pathSeparator → ${pathSeparator}`);
		const promisePaths: string[] = [];
		const promises: Promise<Set<ICompletionResource> | undefined>[] = [];
		const labels: Set<string> = new Set<string>();

		for (const pathDir of paths) {
			// Check if this directory is already cached
			const cachedExecutables = this._cachedExes.get(pathDir);
			logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): cachedExecutables → ${cachedExecutables}`);
			if (cachedExecutables) {
				for (const executable of cachedExecutables) {
					const labelText = typeof executable.label === 'string' ? executable.label : executable.label.label;
					logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): labelText → ${labelText}`);
					labels.add(labelText);
				}
			} else {
				// Not cached, need to scan this directory
				promisePaths.push(pathDir);
				promises.push(this._getExecutablesInSinglePath(pathDir, pathSeparator, labels));
			}
		}

		// Process uncached directories
		if (promises.length > 0) {
			const resultSets = await Promise.all(promises);
			logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): resultSets → ${resultSets}`);
			for (const [i, resultSet] of resultSets.entries()) {
				const pathDir = promisePaths[i];
				if (!this._cachedExes.has(pathDir)) {
					this._cachedExes.set(pathDir, resultSet || new Set());
				}
			}
		}

		// Merge all results from all directories
		const executables = new Set<ICompletionResource>();
		logger.debug(`_doGetExecutablesInPath(env=${env},shellType=${shellType}): executables → ${executables}`);
		const processedPaths: Set<string> = new Set();
		for (const pathDir of paths) {
			if (processedPaths.has(pathDir)) {
				continue;
			}
			processedPaths.add(pathDir);
			const dirExecutables = this._cachedExes.get(pathDir);
			if (dirExecutables) {
				for (const executable of dirExecutables) {
					executables.add(executable);
				}
			}
		}

		return { completionResources: executables, labels };
	}

	private async _getExecutablesInSinglePath(path: string, pathSeparator: string, labels: Set<string>): Promise<Set<ICompletionResource> | undefined> {
		try {
			const dirExists = await fs.stat(path).then(stat => stat.isDirectory()).catch(() => false);
			logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): dirExists → ${dirExists}`);
			if (!dirExists) {
				logger.debug(`>>> Entering _getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels})`);
				logger.error(`Exception in _getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): ${(e as Error).message}`, e);
				logger.debug(`<<< Exiting _getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels})`);
				return undefined;
			}
			const result = new Set<ICompletionResource>();
			logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): result → ${result}`);
			const fileResource = vscode.Uri.file(path);
			logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): fileResource → ${fileResource}`);
			const files = await vscode.workspace.fs.readDirectory(fileResource);
			logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): files → ${files}`);
			const windowsExecutableExtensions = this._windowsExecutableExtensionsCache?.getExtensions();
			await Promise.all(
				files.map(([file, fileType]) => (async () => {
					let kind: vscode.TerminalCompletionItemKind | undefined;
					logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): windowsExecutableExtensions → ${windowsExecutableExtensions}`);
					let formattedPath: string | undefined;
					const resource = vscode.Uri.joinPath(fileResource, file);
					logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): resource → ${resource}`);

					// Skip unknown or directory file types early
					if (fileType === vscode.FileType.Unknown || fileType === vscode.FileType.Directory) {
						return;
					}

					try {
						const lstat = await fs.lstat(resource.fsPath);
						logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): lstat → ${lstat}`);
						if (lstat.isSymbolicLink()) {
							try {
								const symlinkRealPath = await fs.realpath(resource.fsPath);
								logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): symlinkRealPath → ${symlinkRealPath}`);
								const isExec = await isExecutable(symlinkRealPath, windowsExecutableExtensions);
								if (!isExec) {
									return;
								}
								kind = vscode.TerminalCompletionItemKind.Method;
								formattedPath = `${resource.fsPath} -> ${symlinkRealPath}`;
							} catch {
								return;
							}
						}
					} catch {
						// Ignore errors for unreadable files
						return;
					}

					formattedPath = formattedPath ?? getFriendlyResourcePath(resource, pathSeparator);

					// Check if already added or not executable
					if (labels.has(file)) {
						return;
					}

					const isExec = kind === vscode.TerminalCompletionItemKind.Method || await isExecutable(resource.fsPath, windowsExecutableExtensions);
					logger.debug(`_getExecutablesInSinglePath(path=${path},pathSeparator=${pathSeparator},labels=${labels}): isExec → ${isExec}`);
					if (!isExec) {
						return;
					}

					result.add({
						label: file,
						documentation: formattedPath,
						kind: kind ?? vscode.TerminalCompletionItemKind.Method
					});
					labels.add(file);
				})())
			);
			return result;
		} catch (e) {
			// Ignore errors for directories that can't be read
			return undefined;
		}
	}

	private _getConfiguredWindowsExecutableExtensions(): { [key: string]: boolean | undefined } | undefined {
		logger.debug('>>> Entering _getConfiguredWindowsExecutableExtensions()');
		logger.debug('<<< Exiting _getConfiguredWindowsExecutableExtensions()');
		return vscode.workspace.getConfiguration(SettingsIds.SuggestPrefix).get(SettingsIds.CachedWindowsExecutableExtensionsSuffixOnly);
	}
}

export type ITerminalEnvironment = { [key: string]: string | undefined };
