/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILink } from '../../../../editor/common/languages.js';
import { URI } from '../../../../base/common/uri.js';
import * as extpath from '../../../../base/common/extpath.js';
import * as resources from '../../../../base/common/resources.js';
import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Range } from '../../../../editor/common/core/range.js';
import { isWindows } from '../../../../base/common/platform.js';
import { Schemas } from '../../../../base/common/network.js';
import { IWebWorkerServerRequestHandler, IWebWorkerServer } from '../../../../base/common/worker/webWorker.js';
import { WorkerTextModelSyncServer, ICommonModel } from '../../../../editor/common/services/textModelSync/textModelSync.impl.js';

export interface IResourceCreator {
	toResource: (folderRelativePath: string) => URI | null;
}

export class OutputLinkComputer implements IWebWorkerServerRequestHandler {
	_requestHandlerBrand: void = undefined;

	private readonly workerTextModelSyncServer = new WorkerTextModelSyncServer();
	private patterns = new Map<URI /* folder uri */, RegExp[]>();

	constructor(workerServer: IWebWorkerServer) {
		consoleObservableLogger.debug(`>>> Entering constructor(workerServer=${workerServer})`);
		this.workerTextModelSyncServer.bindToServer(workerServer);
		consoleObservableLogger.debug(`<<< Exiting constructor(workerServer=${workerServer})`);
	}

	$setWorkspaceFolders(workspaceFolders: string[]) {
		consoleObservableLogger.debug(`>>> Entering setWorkspaceFolders(workspaceFolders=${workspaceFolders})`);
		this.computePatterns(workspaceFolders);
		consoleObservableLogger.debug(`<<< Exiting setWorkspaceFolders(workspaceFolders=${workspaceFolders})`);
	}

	private computePatterns(_workspaceFolders: string[]): void {

		// Produce patterns for each workspace root we are configured with
		// This means that we will be able to detect links for paths that
		// contain any of the workspace roots as segments.
		const workspaceFolders = _workspaceFolders
			.sort((resourceStrA, resourceStrB) => resourceStrB.length - resourceStrA.length) // longest paths first (for https://github.com/microsoft/vscode/issues/88121)
			.map(resourceStr => URI.parse(resourceStr));

		for (const workspaceFolder of workspaceFolders) {
			consoleObservableLogger.debug(`>>> Entering computePatterns(_workspaceFolders=${_workspaceFolders})`);
			const patterns = OutputLinkComputer.createPatterns(workspaceFolder);
			this.patterns.set(workspaceFolder, patterns);
			consoleObservableLogger.debug(`computePatterns(_workspaceFolders=${_workspaceFolders}): patterns → ${patterns}`);
		}
	}

	private getModel(uri: string): ICommonModel | undefined {
		consoleObservableLogger.debug(`>>> Entering getModel(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getModel(uri=${uri})`);
		return this.workerTextModelSyncServer.getModel(uri);
	}

	$computeLinks(uri: string): ILink[] {
		const model = this.getModel(uri);
		consoleObservableLogger.debug(`$computeLinks(uri=${uri}): model → ${model}`);
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering $computeLinks(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting $computeLinks(uri=${uri})`);
			return [];
		}

		const links: ILink[] = [];
		const lines = strings.splitLines(model.getValue());
		consoleObservableLogger.debug(`$computeLinks(uri=${uri}): lines → ${lines}`);

		// For each workspace root patterns
		for (const [folderUri, folderPatterns] of this.patterns) {
			const resourceCreator: IResourceCreator = {
				toResource: (folderRelativePath: string): URI | null => {
					if (typeof folderRelativePath === 'string') {
						return resources.joinPath(folderUri, folderRelativePath);
					}

					return null;
				}
			};

			for (let i = 0, len = lines.length; i < len; i++) {
				links.push(...OutputLinkComputer.detectLinks(lines[i], i + 1, folderPatterns, resourceCreator));
			}
		}

		return links;
	}

	static createPatterns(workspaceFolder: URI): RegExp[] {
		const patterns: RegExp[] = [];

		const workspaceFolderPath = workspaceFolder.scheme === Schemas.file ? workspaceFolder.fsPath : workspaceFolder.path;
		const workspaceFolderVariants = [workspaceFolderPath];
		if (isWindows && workspaceFolder.scheme === Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering createPatterns(workspaceFolder=${workspaceFolder})`);
			consoleObservableLogger.debug(`<<< Exiting createPatterns(workspaceFolder=${workspaceFolder})`);
			workspaceFolderVariants.push(extpath.toSlashes(workspaceFolderPath));
		}

		for (const workspaceFolderVariant of workspaceFolderVariants) {
			const validPathCharacterPattern = '[^\\s\\(\\):<>\'"]';
			consoleObservableLogger.debug(`createPatterns(workspaceFolder=${workspaceFolder}): validPathCharacterPattern → ${validPathCharacterPattern}`);
			const validPathCharacterOrSpacePattern = `(?:${validPathCharacterPattern}| ${validPathCharacterPattern})`;
			consoleObservableLogger.debug(`createPatterns(workspaceFolder=${workspaceFolder}): validPathCharacterOrSpacePattern → ${validPathCharacterOrSpacePattern}`);
			const pathPattern = `${validPathCharacterOrSpacePattern}+\\.${validPathCharacterPattern}+`;
			const strictPathPattern = `${validPathCharacterPattern}+`;

			// Example: /workspaces/express/server.js on line 8, column 13
			patterns.push(new RegExp(strings.escapeRegExpCharacters(workspaceFolderVariant) + `(${pathPattern}) on line ((\\d+)(, column (\\d+))?)`, 'gi'));

			// Example: /workspaces/express/server.js:line 8, column 13
			patterns.push(new RegExp(strings.escapeRegExpCharacters(workspaceFolderVariant) + `(${pathPattern}):line ((\\d+)(, column (\\d+))?)`, 'gi'));

			// Example: /workspaces/mankala/Features.ts(45): error
			// Example: /workspaces/mankala/Features.ts (45): error
			// Example: /workspaces/mankala/Features.ts(45,18): error
			// Example: /workspaces/mankala/Features.ts (45,18): error
			// Example: /workspaces/mankala/Features Special.ts (45,18): error
			patterns.push(new RegExp(strings.escapeRegExpCharacters(workspaceFolderVariant) + `(${pathPattern})(\\s?\\((\\d+)(,(\\d+))?)\\)`, 'gi'));

			// Example: at /workspaces/mankala/Game.ts
			// Example: at /workspaces/mankala/Game.ts:336
			// Example: at /workspaces/mankala/Game.ts:336:9
			patterns.push(new RegExp(strings.escapeRegExpCharacters(workspaceFolderVariant) + `(${strictPathPattern})(:(\\d+))?(:(\\d+))?`, 'gi'));
		}

		return patterns;
	}

	/**
	 * Detect links. Made static to allow for tests.
	 */
	static detectLinks(line: string, lineIndex: number, patterns: RegExp[], resourceCreator: IResourceCreator): ILink[] {
		const links: ILink[] = [];

		patterns.forEach(pattern => {
			consoleObservableLogger.debug(`>>> Entering detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator})`);
			pattern.lastIndex = 0; // the holy grail of software development

			consoleObservableLogger.debug(`detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): pattern.lastIndex → ${pattern.lastIndex}`);
			let match: RegExpExecArray | null;
			let offset = 0;
			consoleObservableLogger.debug(`detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): offset → ${offset}`);
			while ((match = pattern.exec(line)) !== null) {

				// Convert the relative path information to a resource that we can use in links
				const folderRelativePath = strings.rtrim(match[1], '.').replace(/\\/g, '/'); // remove trailing "." that likely indicate end of sentence
				consoleObservableLogger.debug(`detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): folderRelativePath → ${folderRelativePath}`);
				let resourceString: string | undefined;
				try {
					const resource = resourceCreator.toResource(folderRelativePath);
					consoleObservableLogger.debug(`detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): resource → ${resource}`);
					if (resource) {
						resourceString = resource.toString();
					}
				} catch (error) {
					consoleObservableLogger.error(`Exception in detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): ${(error as Error).message}`, error);
					continue; // we might find an invalid URI and then we dont want to loose all other links
				}

				// Append line/col information to URI if matching
				if (match[3]) {
					const lineNumber = match[3];

					if (match[5]) {
						const columnNumber = match[5];
						resourceString = strings.format('{0}#{1},{2}', resourceString, lineNumber, columnNumber);
					} else {
						resourceString = strings.format('{0}#{1}', resourceString, lineNumber);
					}
				}

				const fullMatch = strings.rtrim(match[0], '.'); // remove trailing "." that likely indicate end of sentence
				consoleObservableLogger.debug(`detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator}): fullMatch → ${fullMatch}`);

				const index = line.indexOf(fullMatch, offset);
				offset = index + fullMatch.length;

				const linkRange = {
					startColumn: index + 1,
					startLineNumber: lineIndex,
					endColumn: index + 1 + fullMatch.length,
					endLineNumber: lineIndex
				};

				if (links.some(link => Range.areIntersectingOrTouching(link.range, linkRange))) {
					return; // Do not detect duplicate links
				}

				links.push({
					range: linkRange,
					url: resourceString
				});
			consoleObservableLogger.debug(`<<< Exiting detectLinks(line=${line},lineIndex=${lineIndex},patterns=${patterns},resourceCreator=${resourceCreator})`);
			}
		});

		return links;
	}
}

export function create(workerServer: IWebWorkerServer): OutputLinkComputer {
	consoleObservableLogger.debug(`>>> Entering create(workerServer=${workerServer})`);
	consoleObservableLogger.debug(`<<< Exiting create(workerServer=${workerServer})`);
	return new OutputLinkComputer(workerServer);
}
