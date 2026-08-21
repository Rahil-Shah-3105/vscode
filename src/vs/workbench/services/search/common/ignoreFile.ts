/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as glob from '../../../../base/common/glob.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { startsWithIgnoreCase } from '../../../../base/common/strings.js';

export class IgnoreFile {

	private isPathIgnored: (path: string, isDir: boolean, parent?: IgnoreFile) => boolean;

	constructor(
		contents: string,
		private readonly location: string,
		private readonly parent?: IgnoreFile,
		private readonly ignoreCase = false) {
		consoleObservableLogger.debug(`>>> Entering constructor(contents=${contents},location=${location},parent=${parent},ignoreCase=${ignoreCase})`);
		if (location[location.length - 1] === '\\') {
			throw Error('Unexpected path format, do not use trailing backslashes');
		}
		if (location[location.length - 1] !== '/') {
			location += '/';
			consoleObservableLogger.debug(`<<< Exiting constructor(contents=${contents},location=${location},parent=${parent},ignoreCase=${ignoreCase})`);
		}
		this.isPathIgnored = this.parseIgnoreFile(contents, this.location, this.parent);
	}

	/**
	 * Updates the contents of the ignore file. Preserving the location and parent
	 * @param contents The new contents of the gitignore file
	 */
	updateContents(contents: string) {
		consoleObservableLogger.debug(`>>> Entering updateContents(contents=${contents})`);
		this.isPathIgnored = this.parseIgnoreFile(contents, this.location, this.parent);
		consoleObservableLogger.debug(`<<< Exiting updateContents(contents=${contents})`);
	}

	/**
	 * Returns true if a path in a traversable directory has not been ignored.
	 *
	 * Note: For performance reasons this does not check if the parent directories have been ignored,
	 * so it should always be used in tandem with `shouldTraverseDir` when walking a directory.
	 *
	 * In cases where a path must be tested in isolation, `isArbitraryPathIncluded` should be used.
	 */
	isPathIncludedInTraversal(path: string, isDir: boolean): boolean {
		if (path[0] !== '/' || path[path.length - 1] === '/') {
			consoleObservableLogger.debug(`>>> Entering isPathIncludedInTraversal(path=${path},isDir=${isDir})`);
			consoleObservableLogger.debug(`<<< Exiting isPathIncludedInTraversal(path=${path},isDir=${isDir})`);
			throw Error('Unexpected path format, expected to begin with slash and end without. got:' + path);
		}

		const ignored = this.isPathIgnored(path, isDir);

		consoleObservableLogger.debug(`isPathIncludedInTraversal(path=${path},isDir=${isDir}): ignored → ${ignored}`);
		return !ignored;
	}

	/**
	 * Returns true if an arbitrary path has not been ignored.
	 * This is an expensive operation and should only be used outside of traversals.
	 */
	isArbitraryPathIgnored(path: string, isDir: boolean): boolean {
		if (path[0] !== '/' || path[path.length - 1] === '/') {
			consoleObservableLogger.debug(`>>> Entering isArbitraryPathIgnored(path=${path},isDir=${isDir})`);
			consoleObservableLogger.debug(`<<< Exiting isArbitraryPathIgnored(path=${path},isDir=${isDir})`);
			throw Error('Unexpected path format, expected to begin with slash and end without. got:' + path);
		}

		const segments = path.split('/').filter(x => x);
		consoleObservableLogger.debug(`isArbitraryPathIgnored(path=${path},isDir=${isDir}): segments → ${segments}`);
		let ignored = false;
		consoleObservableLogger.debug(`isArbitraryPathIgnored(path=${path},isDir=${isDir}): ignored → ${ignored}`);

		let walkingPath = '';
		consoleObservableLogger.debug(`isArbitraryPathIgnored(path=${path},isDir=${isDir}): walkingPath → ${walkingPath}`);

		for (let i = 0; i < segments.length; i++) {
			const isLast = i === segments.length - 1;
			const segment = segments[i];

			walkingPath = walkingPath + '/' + segment;

			if (!this.isPathIncludedInTraversal(walkingPath, isLast ? isDir : true)) {
				ignored = true;
				break;
			}
		}

		return ignored;
	}

	private gitignoreLinesToExpression(lines: string[], dirPath: string, trimForExclusions: boolean): glob.ParsedExpression {
		const includeLines = lines.map(line => this.gitignoreLineToGlob(line, dirPath));
		consoleObservableLogger.debug(`gitignoreLinesToExpression(lines=${lines},dirPath=${dirPath},trimForExclusions=${trimForExclusions}): includeLines → ${includeLines}`);

		const includeExpression: glob.IExpression = Object.create(null);
		for (const line of includeLines) {
			consoleObservableLogger.debug(`>>> Entering gitignoreLinesToExpression(lines=${lines},dirPath=${dirPath},trimForExclusions=${trimForExclusions})`);
			consoleObservableLogger.debug(`<<< Exiting gitignoreLinesToExpression(lines=${lines},dirPath=${dirPath},trimForExclusions=${trimForExclusions})`);
			includeExpression[line] = true;
		}

		return glob.parse(includeExpression, { trimForExclusions, ignoreCase: this.ignoreCase });
	}

	private parseIgnoreFile(ignoreContents: string, dirPath: string, parent: IgnoreFile | undefined): (path: string, isDir: boolean) => boolean {
		const contentLines = ignoreContents
			.split('\n')
			.map(line => line.trim())
			.filter(line => line && line[0] !== '#');

		// Pull out all the lines that end with `/`, those only apply to directories
		const fileLines = contentLines.filter(line => !line.endsWith('/'));
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): fileLines → ${fileLines}`);

		const fileIgnoreLines = fileLines.filter(line => !line.includes('!'));
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): fileIgnoreLines → ${fileIgnoreLines}`);
		const isFileIgnored = this.gitignoreLinesToExpression(fileIgnoreLines, dirPath, true);
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): isFileIgnored → ${isFileIgnored}`);

		// TODO: Slight hack... this naive approach may reintroduce too many files in cases of weirdly complex .gitignores
		const fileIncludeLines = fileLines.filter(line => line.includes('!')).map(line => line.replace(/!/g, ''));
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): fileIncludeLines → ${fileIncludeLines}`);
		const isFileIncluded = this.gitignoreLinesToExpression(fileIncludeLines, dirPath, false);
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): isFileIncluded → ${isFileIncluded}`);

		// When checking if a dir is ignored we can use all lines
		const dirIgnoreLines = contentLines.filter(line => !line.includes('!'));
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): dirIgnoreLines → ${dirIgnoreLines}`);
		const isDirIgnored = this.gitignoreLinesToExpression(dirIgnoreLines, dirPath, true);
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): isDirIgnored → ${isDirIgnored}`);

		// Same hack.
		const dirIncludeLines = contentLines.filter(line => line.includes('!')).map(line => line.replace(/!/g, ''));
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): dirIncludeLines → ${dirIncludeLines}`);
		const isDirIncluded = this.gitignoreLinesToExpression(dirIncludeLines, dirPath, false);
		consoleObservableLogger.debug(`parseIgnoreFile(ignoreContents=${ignoreContents},dirPath=${dirPath},parent=${parent}): isDirIncluded → ${isDirIncluded}`);

		const isPathIgnored = (path: string, isDir: boolean) => {
			consoleObservableLogger.debug(`>>> Entering isPathIgnored(path=${path},isDir=${isDir})`);
			if (!(this.ignoreCase ? startsWithIgnoreCase(path, dirPath) : path.startsWith(dirPath))) { return false; }

			const dirIncluded = isDir && isDirIncluded(path);
			consoleObservableLogger.debug(`isPathIgnored(path=${path},isDir=${isDir}): dirIncluded → ${dirIncluded}`);
			if (isDir && isDirIgnored(path) && !dirIncluded) { return true; }

			const fileIncluded = isFileIncluded(path);
			consoleObservableLogger.debug(`isPathIgnored(path=${path},isDir=${isDir}): fileIncluded → ${fileIncluded}`);
			if (isFileIgnored(path) && !fileIncluded) { return true; }

			// If this file explicitly un-ignores a path via a negation pattern
			// (e.g., `!.myconfig/`), do not delegate to the parent. In git, a
			// negation in a child .gitignore overrides a positive pattern in a
			// parent or global .gitignore.
			if (dirIncluded || fileIncluded) { return false; }

			if (parent) { return parent.isPathIgnored(path, isDir); }

			consoleObservableLogger.debug(`<<< Exiting isPathIgnored(path=${path},isDir=${isDir})`);
			return false;
		};

		return isPathIgnored;
	}

	private gitignoreLineToGlob(line: string, dirPath: string): string {
		const firstSep = line.indexOf('/');
		if (firstSep === -1 || firstSep === line.length - 1) {
			consoleObservableLogger.debug(`>>> Entering gitignoreLineToGlob(line=${line},dirPath=${dirPath})`);
			line = '**/' + line;
		} else {
			if (firstSep === 0) {
				if (dirPath.slice(-1) === '/') {
					line = line.slice(1);
				}
			} else {
				if (dirPath.slice(-1) !== '/') {
					line = '/' + line;
				}
			}
			line = dirPath + line;
		}

		consoleObservableLogger.debug(`gitignoreLineToGlob(line=${line},dirPath=${dirPath}): line → ${line}`);
		return line;
	}
}
