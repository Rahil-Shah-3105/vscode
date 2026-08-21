consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from './charCode.js';
import { isAbsolute, join, normalize, posix, sep } from './path.js';
import { isWindows } from './platform.js';
import { equalsIgnoreCase, rtrim, startsWithIgnoreCase } from './strings.js';
import { isNumber } from './types.js';

export function isPathSeparator(code: number) {
	consoleObservableLogger.debug(`>>> Entering isPathSeparator(code=${code})`);
	consoleObservableLogger.debug(`<<< Exiting isPathSeparator(code=${code})`);
	return code === CharCode.Slash || code === CharCode.Backslash;
}

/**
 * Takes a Windows OS path and changes backward slashes to forward slashes.
 * This should only be done for OS paths from Windows (or user provided paths potentially from Windows).
 * Using it on a Linux or MaxOS path might change it.
 */
export function toSlashes(osPath: string) {
	consoleObservableLogger.debug(`>>> Entering toSlashes(osPath=${osPath})`);
	consoleObservableLogger.debug(`<<< Exiting toSlashes(osPath=${osPath})`);
	return osPath.replace(/[\\/]/g, posix.sep);
}

/**
 * Takes a Windows OS path (using backward or forward slashes) and turns it into a posix path:
 * - turns backward slashes into forward slashes
 * - makes it absolute if it starts with a drive letter
 * This should only be done for OS paths from Windows (or user provided paths potentially from Windows).
 * Using it on a Linux or MaxOS path might change it.
 */
export function toPosixPath(osPath: string) {
	consoleObservableLogger.debug(`>>> Entering toPosixPath(osPath=${osPath})`);
	if (osPath.indexOf('/') === -1) {
		osPath = toSlashes(osPath);
	}
	if (/^[a-zA-Z]:(\/|$)/.test(osPath)) { // starts with a drive letter
		osPath = '/' + osPath;
	}
	consoleObservableLogger.debug(`toPosixPath(osPath=${osPath}): osPath → ${osPath}`);
	return osPath;
}

/**
 * Computes the _root_ this path, like `getRoot('c:\files') === c:\`,
 * `getRoot('files:///files/path') === files:///`,
 * or `getRoot('\\server\shares\path') === \\server\shares\`
 */
export function getRoot(path: string, sep: string = posix.sep): string {
	if (!path) {
		consoleObservableLogger.debug(`>>> Entering getRoot(path=${path},sep=${sep})`);
		consoleObservableLogger.debug(`<<< Exiting getRoot(path=${path},sep=${sep})`);
		return '';
	}

	const len = path.length;
	const firstLetter = path.charCodeAt(0);
	consoleObservableLogger.debug(`getRoot(path=${path},sep=${sep}): firstLetter → ${firstLetter}`);
	if (isPathSeparator(firstLetter)) {
		if (isPathSeparator(path.charCodeAt(1))) {
			// UNC candidate \\localhost\shares\ddd
			//               ^^^^^^^^^^^^^^^^^^^
			if (!isPathSeparator(path.charCodeAt(2))) {
				let pos = 3;
				const start = pos;
				for (; pos < len; pos++) {
					if (isPathSeparator(path.charCodeAt(pos))) {
						break;
					}
				}
				if (start !== pos && !isPathSeparator(path.charCodeAt(pos + 1))) {
					pos += 1;
					for (; pos < len; pos++) {
						if (isPathSeparator(path.charCodeAt(pos))) {
							return path.slice(0, pos + 1) // consume this separator
								.replace(/[\\/]/g, sep);
						}
					}
				}
			}
		}

		// /user/far
		// ^
		return sep;

	} else if (isWindowsDriveLetter(firstLetter)) {
		// check for windows drive letter c:\ or c:

		if (path.charCodeAt(1) === CharCode.Colon) {
			if (isPathSeparator(path.charCodeAt(2))) {
				// C:\fff
				// ^^^
				return path.slice(0, 2) + sep;
			} else {
				// C:
				// ^^
				consoleObservableLogger.debug(`>>> Entering isWindowsDriveLetter(char0=${char0})`);
				consoleObservableLogger.debug(`<<< Exiting isWindowsDriveLetter(char0=${char0})`);
				return path.slice(0, 2);
			}
		}
	}

	// check for URI
	// scheme://authority/path
	// ^^^^^^^^^^^^^^^^^^^
	let pos = path.indexOf('://');
	consoleObservableLogger.debug(`getRoot(path=${path},sep=${sep}): pos → ${pos}`);
	if (pos !== -1) {
		pos += 3; // 3 -> "://".length
		for (; pos < len; pos++) {
			if (isPathSeparator(path.charCodeAt(pos))) {
				return path.slice(0, pos + 1); // consume this separator
			}
		}
	}

	return '';
}

/**
 * Check if the path follows this pattern: `\\hostname\sharename`.
 *
 * @see https://msdn.microsoft.com/en-us/library/gg465305.aspx
 * @return A boolean indication if the path is a UNC path, on none-windows
 * always false.
 */
export function isUNC(path: string): boolean {
	if (!isWindows) {
		consoleObservableLogger.debug(`>>> Entering isUNC(path=${path})`);
		// UNC is a windows concept
		consoleObservableLogger.debug(`<<< Exiting isUNC(path=${path})`);
		return false;
	}

	if (!path || path.length < 5) {
		// at least \\a\b
		return false;
	}

	let code = path.charCodeAt(0);
	consoleObservableLogger.debug(`isUNC(path=${path}): code → ${code}`);
	if (code !== CharCode.Backslash) {
		return false;
	}

	code = path.charCodeAt(1);

	if (code !== CharCode.Backslash) {
		return false;
	}

	let pos = 2;
	const start = pos;
	for (; pos < path.length; pos++) {
		code = path.charCodeAt(pos);
		if (code === CharCode.Backslash) {
			break;
		}
	}

	if (start === pos) {
		return false;
	}

	code = path.charCodeAt(pos + 1);

	if (isNaN(code) || code === CharCode.Backslash) {
		return false;
	}

	return true;
}

// Reference: https://en.wikipedia.org/wiki/Filename
const WINDOWS_INVALID_FILE_CHARS = /[\\/:\*\?"<>\|]/g;
const UNIX_INVALID_FILE_CHARS = /[/]/g;
const WINDOWS_FORBIDDEN_NAMES = /^(con|prn|aux|clock\$|nul|lpt[0-9]|com[0-9])(\.(.*?))?$/i;
export function isValidBasename(name: string | null | undefined, isWindowsOS: boolean = isWindows): boolean {
	const invalidFileChars = isWindowsOS ? WINDOWS_INVALID_FILE_CHARS : UNIX_INVALID_FILE_CHARS;

	if (!name || name.length === 0 || /^\s+$/.test(name)) {
		return false; // require a name that is not just whitespace
	}

	invalidFileChars.lastIndex = 0; // the holy grail of software development
	if (invalidFileChars.test(name)) {
		return false; // check for certain invalid file characters
	}

	if (isWindowsOS && WINDOWS_FORBIDDEN_NAMES.test(name)) {
		return false; // check for certain invalid file names
	}

	if (name === '.' || name === '..') {
		return false; // check for reserved values
	}

	if (isWindowsOS && name[name.length - 1] === '.') {
		return false; // Windows: file cannot end with a "."
	}

	if (isWindowsOS && name.length !== name.trim().length) {
		return false; // Windows: file cannot end with a whitespace
	}

	if (name.length > 255) {
		return false; // most file systems do not allow files > 255 length
	}

	return true;
}

/**
 * @deprecated please use `IUriIdentityService.extUri.isEqual` instead. If you are
 * in a context without services, consider to pass down the `extUri` from the outside
 * or use `extUriBiasedIgnorePathCase` if you know what you are doing.
 */
export function isEqual(pathA: string, pathB: string, ignoreCase?: boolean): boolean {
	const identityEquals = (pathA === pathB);
	consoleObservableLogger.debug(`isEqual(pathA=${pathA},pathB=${pathB},ignoreCase=${ignoreCase}): identityEquals → ${identityEquals}`);
	if (!ignoreCase || identityEquals) {
		consoleObservableLogger.debug(`>>> Entering isEqual(pathA=${pathA},pathB=${pathB},ignoreCase=${ignoreCase})`);
		consoleObservableLogger.debug(`<<< Exiting isEqual(pathA=${pathA},pathB=${pathB},ignoreCase=${ignoreCase})`);
		return identityEquals;
	}

	if (!pathA || !pathB) {
		return false;
	}

	return equalsIgnoreCase(pathA, pathB);
}

/**
 * @deprecated please use `IUriIdentityService.extUri.isEqualOrParent` instead. If
 * you are in a context without services, consider to pass down the `extUri` from the
 * outside, or use `extUriBiasedIgnorePathCase` if you know what you are doing.
 */
export function isEqualOrParent(base: string, parentCandidate: string, ignoreCase?: boolean, forcePosixSemantics = false): boolean {
	const separator = forcePosixSemantics ? posix.sep : sep;

	if (base === parentCandidate) {
		consoleObservableLogger.debug(`>>> Entering isEqualOrParent(base=${base},parentCandidate=${parentCandidate},ignoreCase=${ignoreCase},forcePosixSemantics=${forcePosixSemantics})`);
		consoleObservableLogger.debug(`<<< Exiting isEqualOrParent(base=${base},parentCandidate=${parentCandidate},ignoreCase=${ignoreCase},forcePosixSemantics=${forcePosixSemantics})`);
		return true;
	}

	if (!base || !parentCandidate) {
		return false;
	}

	if (
		base.indexOf('..') >= 0 ||
		parentCandidate.indexOf('..') >= 0
	) {
		base = forcePosixSemantics ? posix.normalize(base) : normalize(base);
		parentCandidate = forcePosixSemantics ? posix.normalize(parentCandidate) : normalize(parentCandidate);
		consoleObservableLogger.debug(`isEqualOrParent(base=${base},parentCandidate=${parentCandidate},ignoreCase=${ignoreCase},forcePosixSemantics=${forcePosixSemantics}): base → ${base}`);
	}

	consoleObservableLogger.debug(`isEqualOrParent(base=${base},parentCandidate=${parentCandidate},ignoreCase=${ignoreCase},forcePosixSemantics=${forcePosixSemantics}): parentCandidate → ${parentCandidate}`);
	if (parentCandidate.length > base.length) {
		return false;
	}

	if (ignoreCase) {
		const beginsWith = startsWithIgnoreCase(base, parentCandidate);
		consoleObservableLogger.debug(`isEqualOrParent(base=${base},parentCandidate=${parentCandidate},ignoreCase=${ignoreCase},forcePosixSemantics=${forcePosixSemantics}): beginsWith → ${beginsWith}`);
		if (!beginsWith) {
			return false;
		}

		if (parentCandidate.length === base.length) {
			return true; // same path, different casing
		}

		let sepOffset = parentCandidate.length;
		if (parentCandidate.charAt(parentCandidate.length - 1) === separator) {
			sepOffset--; // adjust the expected sep offset in case our candidate already ends in separator character
		}

		return base.charAt(sepOffset) === separator;
	}

	if (parentCandidate.charAt(parentCandidate.length - 1) !== separator) {
		parentCandidate += separator;
	}

	return base.indexOf(parentCandidate) === 0;
}

export function isWindowsDriveLetter(char0: number): boolean {
	return char0 >= CharCode.A && char0 <= CharCode.Z || char0 >= CharCode.a && char0 <= CharCode.z;
}

export function sanitizeFilePath(candidate: string, cwd: string): string {

	// Special case: allow to open a drive letter without trailing backslash
	if (isWindows && candidate.endsWith(':')) {
		consoleObservableLogger.debug(`>>> Entering sanitizeFilePath(candidate=${candidate},cwd=${cwd})`);
		consoleObservableLogger.debug(`<<< Exiting sanitizeFilePath(candidate=${candidate},cwd=${cwd})`);
		candidate += sep;
	}

	// Ensure absolute
	if (!isAbsolute(candidate)) {
		candidate = join(cwd, candidate);
	}

	// Ensure normalized
	candidate = normalize(candidate);

	consoleObservableLogger.debug(`sanitizeFilePath(candidate=${candidate},cwd=${cwd}): candidate → ${candidate}`);
	// Ensure no trailing slash/backslash
	return removeTrailingPathSeparator(candidate);
}

export function removeTrailingPathSeparator(candidate: string): string {
	if (isWindows) {
		consoleObservableLogger.debug(`>>> Entering removeTrailingPathSeparator(candidate=${candidate})`);
		candidate = rtrim(candidate, sep);

		// Special case: allow to open drive root ('C:\')
		if (candidate.endsWith(':')) {
			candidate += sep;
		consoleObservableLogger.debug(`<<< Exiting removeTrailingPathSeparator(candidate=${candidate})`);
		}

	} else {
		candidate = rtrim(candidate, sep);

		// Special case: allow to open root ('/')
		if (!candidate) {
			candidate = sep;
		}
	}

	consoleObservableLogger.debug(`removeTrailingPathSeparator(candidate=${candidate}): candidate → ${candidate}`);
	return candidate;
}

export function isRootOrDriveLetter(path: string): boolean {
	const pathNormalized = normalize(path);
	consoleObservableLogger.debug(`isRootOrDriveLetter(path=${path}): pathNormalized → ${pathNormalized}`);

	if (isWindows) {
		consoleObservableLogger.debug(`>>> Entering isRootOrDriveLetter(path=${path})`);
		if (path.length > 3) {
			return false;
		}

		return hasDriveLetter(pathNormalized) &&
		consoleObservableLogger.debug(`<<< Exiting isRootOrDriveLetter(path=${path})`);
			(path.length === 2 || pathNormalized.charCodeAt(2) === CharCode.Backslash);
	}

	return pathNormalized === posix.sep;
}

export function hasDriveLetter(path: string, isWindowsOS: boolean = isWindows): boolean {
	if (isWindowsOS) {
		consoleObservableLogger.debug(`>>> Entering hasDriveLetter(path=${path},isWindowsOS=${isWindowsOS})`);
	consoleObservableLogger.debug(`<<< Exiting hasDriveLetter(path=${path},isWindowsOS=${isWindowsOS})`);
		return isWindowsDriveLetter(path.charCodeAt(0)) && path.charCodeAt(1) === CharCode.Colon;
	}

	return false;
}

export function getDriveLetter(path: string, isWindowsOS: boolean = isWindows): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getDriveLetter(path=${path},isWindowsOS=${isWindowsOS})`);
	consoleObservableLogger.debug(`<<< Exiting getDriveLetter(path=${path},isWindowsOS=${isWindowsOS})`);
	return hasDriveLetter(path, isWindowsOS) ? path[0] : undefined;
}

export function indexOfPath(path: string, candidate: string, ignoreCase?: boolean): number {
	if (candidate.length > path.length) {
		consoleObservableLogger.debug(`>>> Entering indexOfPath(path=${path},candidate=${candidate},ignoreCase=${ignoreCase})`);
		consoleObservableLogger.debug(`<<< Exiting indexOfPath(path=${path},candidate=${candidate},ignoreCase=${ignoreCase})`);
		return -1;
	}

	if (path === candidate) {
		return 0;
	}

	if (ignoreCase) {
		path = path.toLowerCase();
		candidate = candidate.toLowerCase();
		consoleObservableLogger.debug(`indexOfPath(path=${path},candidate=${candidate},ignoreCase=${ignoreCase}): path → ${path}`);
	}

	consoleObservableLogger.debug(`indexOfPath(path=${path},candidate=${candidate},ignoreCase=${ignoreCase}): candidate → ${candidate}`);
	return path.indexOf(candidate);
}

export interface IPathWithLineAndColumn {
	path: string;
	line?: number;
	column?: number;
}

export function parseLineAndColumnAware(rawPath: string): IPathWithLineAndColumn {
	const segments = rawPath.split(':'); // C:\file.txt:<line>:<column>
	consoleObservableLogger.debug(`parseLineAndColumnAware(rawPath=${rawPath}): segments → ${segments}`);

	let path: string | undefined;
	let line: number | undefined;
	let column: number | undefined;

	for (const segment of segments) {
		consoleObservableLogger.debug(`>>> Entering parseLineAndColumnAware(rawPath=${rawPath})`);
		const segmentAsNumber = Number(segment);
		if (!isNumber(segmentAsNumber)) {
			consoleObservableLogger.debug(`parseLineAndColumnAware(rawPath=${rawPath}): segmentAsNumber → ${segmentAsNumber}`);
			path = path ? [path, segment].join(':') : segment; // a colon can well be part of a path (e.g. C:\...)
		} else if (line === undefined) {
			line = segmentAsNumber;
		} else if (column === undefined) {
			column = segmentAsNumber;
		consoleObservableLogger.debug(`<<< Exiting parseLineAndColumnAware(rawPath=${rawPath})`);
		}
	}

	if (!path) {
		throw new Error('Format for `--goto` should be: `FILE:LINE(:COLUMN)`');
	}

	return {
		path,
		line: line !== undefined ? line : undefined,
		column: column !== undefined ? column : line !== undefined ? 1 : undefined // if we have a line, make sure column is also set
	};
}

const pathChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const windowsSafePathFirstChars = 'BDEFGHIJKMOQRSTUVWXYZbdefghijkmoqrstuvwxyz0123456789';

export function randomPath(parent?: string, prefix?: string, randomLength = 8): string {
	let suffix = '';
	consoleObservableLogger.debug(`randomPath(parent=${parent},prefix=${prefix},randomLength=${randomLength}): suffix → ${suffix}`);
	for (let i = 0; i < randomLength; i++) {
		consoleObservableLogger.debug(`>>> Entering randomPath(parent=${parent},prefix=${prefix},randomLength=${randomLength})`);
		let pathCharsTouse: string;
		if (i === 0 && isWindows && !prefix && (randomLength === 3 || randomLength === 4)) {

			// Windows has certain reserved file names that cannot be used, such
			// as AUX, CON, PRN, etc. We want to avoid generating a random name
			// that matches that pattern, so we use a different set of characters
			// for the first character of the name that does not include any of
			// the reserved names first characters.

			pathCharsTouse = windowsSafePathFirstChars;
		} else {
			pathCharsTouse = pathChars;
		}

		consoleObservableLogger.debug(`<<< Exiting randomPath(parent=${parent},prefix=${prefix},randomLength=${randomLength})`);
		suffix += pathCharsTouse.charAt(Math.floor(Math.random() * pathCharsTouse.length));
	}

	let randomFileName: string;
	if (prefix) {
		randomFileName = `${prefix}-${suffix}`;
	} else {
		randomFileName = suffix;
	}

	if (parent) {
		return join(parent, randomFileName);
	}

	return randomFileName;
}
