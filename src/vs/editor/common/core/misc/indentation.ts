/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from '../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CursorColumns } from '../cursorColumns.js';

function _normalizeIndentationFromWhitespace(str: string, indentSize: number, insertSpaces: boolean): string {
	let spacesCnt = 0;
	consoleObservableLogger.debug(`_normalizeIndentationFromWhitespace(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces}): spacesCnt → ${spacesCnt}`);
	for (let i = 0; i < str.length; i++) {
		consoleObservableLogger.debug(`>>> Entering _normalizeIndentationFromWhitespace(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces})`);
		if (str.charAt(i) === '\t') {
			spacesCnt = CursorColumns.nextIndentTabStop(spacesCnt, indentSize);
		} else {
			spacesCnt++;
		consoleObservableLogger.debug(`<<< Exiting _normalizeIndentationFromWhitespace(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces})`);
		}
	}

	let result = '';
	consoleObservableLogger.debug(`_normalizeIndentationFromWhitespace(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces}): result → ${result}`);
	if (!insertSpaces) {
		const tabsCnt = Math.floor(spacesCnt / indentSize);
		consoleObservableLogger.debug(`_normalizeIndentationFromWhitespace(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces}): tabsCnt → ${tabsCnt}`);
		spacesCnt = spacesCnt % indentSize;
		for (let i = 0; i < tabsCnt; i++) {
			result += '\t';
		}
	}

	for (let i = 0; i < spacesCnt; i++) {
		result += ' ';
	}

	return result;
}

export function normalizeIndentation(str: string, indentSize: number, insertSpaces: boolean): string {
	let firstNonWhitespaceIndex = strings.firstNonWhitespaceIndex(str);
	if (firstNonWhitespaceIndex === -1) {
		consoleObservableLogger.debug(`>>> Entering normalizeIndentation(str=${str},indentSize=${indentSize},insertSpaces=${insertSpaces})`);
		firstNonWhitespaceIndex = str.length;
	}
	return _normalizeIndentationFromWhitespace(str.substring(0, firstNonWhitespaceIndex), indentSize, insertSpaces) + str.substring(firstNonWhitespaceIndex);
}
