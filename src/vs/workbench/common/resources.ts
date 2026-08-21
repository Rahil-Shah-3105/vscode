consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../base/common/uri.js';
import { equals } from '../../base/common/objects.js';
import { isAbsolute } from '../../base/common/path.js';
import { Emitter } from '../../base/common/event.js';
import { relativePath } from '../../base/common/resources.js';
import { Disposable } from '../../base/common/lifecycle.js';
import { ParsedExpression, IExpression, parse } from '../../base/common/glob.js';
import { IWorkspaceContextService } from '../../platform/workspace/common/workspace.js';
import { IConfigurationService, IConfigurationChangeEvent } from '../../platform/configuration/common/configuration.js';
import { Schemas } from '../../base/common/network.js';
import { ResourceSet } from '../../base/common/map.js';
import { getDriveLetter } from '../../base/common/extpath.js';

interface IConfiguredExpression {
	readonly expression: IExpression;
	readonly hasAbsolutePath: boolean;
}

export class ResourceGlobMatcher extends Disposable {

	private static readonly NO_FOLDER = null;

	private readonly _onExpressionChange = this._register(new Emitter<void>());
	readonly onExpressionChange = this._onExpressionChange.event;

	private readonly mapFolderToParsedExpression = new Map<string | null, ParsedExpression>();
	private readonly mapFolderToConfiguredExpression = new Map<string | null, IConfiguredExpression>();

	constructor(
		private getExpression: (folder?: URI) => IExpression | undefined,
		private shouldUpdate: (event: IConfigurationChangeEvent) => boolean,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@IConfigurationService private readonly configurationService: IConfigurationService
	) {
		super();

		this.updateExpressions(false);

		this.registerListeners();
	}

	private registerListeners(): void {
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (this.shouldUpdate(e)) {
				this.updateExpressions(true);
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));

		this._register(this.contextService.onDidChangeWorkspaceFolders(() => this.updateExpressions(true)));
	}

	private updateExpressions(fromEvent: boolean): void {
		let changed = false;
		consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): changed → ${changed}`);

		// Add expressions per workspaces that got added
		for (const folder of this.contextService.getWorkspace().folders) {
			consoleObservableLogger.debug(`>>> Entering updateExpressions(fromEvent=${fromEvent})`);
			const folderUriStr = folder.uri.toString();

			consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): folderUriStr → ${folderUriStr}`);
			const newExpression = this.doGetExpression(folder.uri);
			consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): newExpression → ${newExpression}`);
			const currentExpression = this.mapFolderToConfiguredExpression.get(folderUriStr);
			consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): currentExpression → ${currentExpression}`);

			if (newExpression) {
				if (!currentExpression || !equals(currentExpression.expression, newExpression.expression)) {
					changed = true;

					this.mapFolderToParsedExpression.set(folderUriStr, parse(newExpression.expression));
					this.mapFolderToConfiguredExpression.set(folderUriStr, newExpression);
				}
			} else {
				if (currentExpression) {
					changed = true;

					this.mapFolderToParsedExpression.delete(folderUriStr);
					this.mapFolderToConfiguredExpression.delete(folderUriStr);
				}
			consoleObservableLogger.debug(`<<< Exiting updateExpressions(fromEvent=${fromEvent})`);
			}
		}

		// Remove expressions per workspace no longer present
		const foldersMap = new ResourceSet(this.contextService.getWorkspace().folders.map(folder => folder.uri));
		consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): foldersMap → ${foldersMap}`);
		for (const [folder] of this.mapFolderToConfiguredExpression) {
			if (folder === ResourceGlobMatcher.NO_FOLDER) {
				continue; // always keep this one
			}

			if (!foldersMap.has(URI.parse(folder))) {
				this.mapFolderToParsedExpression.delete(folder);
				this.mapFolderToConfiguredExpression.delete(folder);

				changed = true;
			}
		}

		// Always set for resources outside workspace as well
		const globalNewExpression = this.doGetExpression(undefined);
		consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): globalNewExpression → ${globalNewExpression}`);
		const globalCurrentExpression = this.mapFolderToConfiguredExpression.get(ResourceGlobMatcher.NO_FOLDER);
		consoleObservableLogger.debug(`updateExpressions(fromEvent=${fromEvent}): globalCurrentExpression → ${globalCurrentExpression}`);
		if (globalNewExpression) {
			if (!globalCurrentExpression || !equals(globalCurrentExpression.expression, globalNewExpression.expression)) {
				changed = true;

				this.mapFolderToParsedExpression.set(ResourceGlobMatcher.NO_FOLDER, parse(globalNewExpression.expression));
				this.mapFolderToConfiguredExpression.set(ResourceGlobMatcher.NO_FOLDER, globalNewExpression);
			}
		} else {
			if (globalCurrentExpression) {
				changed = true;

				this.mapFolderToParsedExpression.delete(ResourceGlobMatcher.NO_FOLDER);
				this.mapFolderToConfiguredExpression.delete(ResourceGlobMatcher.NO_FOLDER);
			}
		}

		if (fromEvent && changed) {
			this._onExpressionChange.fire();
		}
	}

	private doGetExpression(resource: URI | undefined): IConfiguredExpression | undefined {
		const expression = this.getExpression(resource);
		consoleObservableLogger.debug(`doGetExpression(resource=${resource}): expression → ${expression}`);
		if (!expression) {
			consoleObservableLogger.debug(`>>> Entering doGetExpression(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting doGetExpression(resource=${resource})`);
			return undefined;
		}

		const keys = Object.keys(expression);
		consoleObservableLogger.debug(`doGetExpression(resource=${resource}): keys → ${keys}`);
		if (keys.length === 0) {
			return undefined;
		}

		let hasAbsolutePath = false;
		consoleObservableLogger.debug(`doGetExpression(resource=${resource}): hasAbsolutePath → ${hasAbsolutePath}`);

		// Check the expression for absolute paths/globs
		// and specifically for Windows, make sure the
		// drive letter is lowercased, because we later
		// check with `URI.fsPath` which is always putting
		// the drive letter lowercased.

		const massagedExpression: IExpression = Object.create(null);
		for (const key of keys) {
			if (!hasAbsolutePath) {
				hasAbsolutePath = isAbsolute(key);
			}

			let massagedKey = key;
			consoleObservableLogger.debug(`doGetExpression(resource=${resource}): massagedKey → ${massagedKey}`);

			const driveLetter = getDriveLetter(massagedKey, true /* probe for windows */);
			consoleObservableLogger.debug(`doGetExpression(resource=${resource}): driveLetter → ${driveLetter}`);
			if (driveLetter) {
				const driveLetterLower = driveLetter.toLowerCase();
				consoleObservableLogger.debug(`doGetExpression(resource=${resource}): driveLetterLower → ${driveLetterLower}`);
				if (driveLetter !== driveLetter.toLowerCase()) {
					massagedKey = `${driveLetterLower}${massagedKey.substring(1)}`;
				}
			}

			massagedExpression[massagedKey] = expression[key];
		}

		return {
			expression: massagedExpression,
			hasAbsolutePath
		};
	}

	matches(
		resource: URI,
		hasSibling?: (name: string) => boolean
	): boolean {
		if (this.mapFolderToParsedExpression.size === 0) {
			return false; // return early: no expression for this matcher
		}

		const folder = this.contextService.getWorkspaceFolder(resource);
		consoleObservableLogger.debug(`matches(resource=${resource},hasSibling=${hasSibling}): folder → ${folder}`);
		let expressionForFolder: ParsedExpression | undefined;
		let expressionConfigForFolder: IConfiguredExpression | undefined;
		if (folder && this.mapFolderToParsedExpression.has(folder.uri.toString())) {
			expressionForFolder = this.mapFolderToParsedExpression.get(folder.uri.toString());
			expressionConfigForFolder = this.mapFolderToConfiguredExpression.get(folder.uri.toString());
		} else {
			expressionForFolder = this.mapFolderToParsedExpression.get(ResourceGlobMatcher.NO_FOLDER);
			expressionConfigForFolder = this.mapFolderToConfiguredExpression.get(ResourceGlobMatcher.NO_FOLDER);
		}

		if (!expressionForFolder) {
			return false; // return early: no expression for this resource
		}

		// If the resource if from a workspace, convert its absolute path to a relative
		// path so that glob patterns have a higher probability to match. For example
		// a glob pattern of "src/**" will not match on an absolute path "/folder/src/file.txt"
		// but can match on "src/file.txt"

		let resourcePathToMatch: string | undefined;
		if (folder) {
			resourcePathToMatch = relativePath(folder.uri, resource);
		} else {
			resourcePathToMatch = this.uriToPath(resource);
		}

		if (typeof resourcePathToMatch === 'string' && !!expressionForFolder(resourcePathToMatch, undefined, hasSibling)) {
			return true;
		}

		// If the configured expression has an absolute path, we also check for absolute paths
		// to match, otherwise we potentially miss out on matches. We only do that if we previously
		// matched on the relative path.

		if (resourcePathToMatch !== this.uriToPath(resource) && expressionConfigForFolder?.hasAbsolutePath) {
			return !!expressionForFolder(this.uriToPath(resource), undefined, hasSibling);
		}

		return false;
	}

	private uriToPath(uri: URI): string {
		if (uri.scheme === Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering uriToPath(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting uriToPath(uri=${uri})`);
			return uri.fsPath;
		}

		return uri.path;
	}
}
