consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../base/common/charCode.js';

/**
 * Returns:
 *  - -1 => the line consists of whitespace
 *  - otherwise => the indent level is returned value
 */
export function computeIndentLevel(line: string, tabSize: number): number {
	let indent = 0;
	consoleObservableLogger.debug(`computeIndentLevel(line=${line},tabSize=${tabSize}): indent → ${indent}`);
	let i = 0;
	const len = line.length;

	while (i < len) {
		consoleObservableLogger.debug(`>>> Entering computeIndentLevel(line=${line},tabSize=${tabSize})`);
		const chCode = line.charCodeAt(i);
		if (chCode === CharCode.Space) {
			consoleObservableLogger.debug(`computeIndentLevel(line=${line},tabSize=${tabSize}): chCode → ${chCode}`);
			indent++;
		} else if (chCode === CharCode.Tab) {
			indent = indent - indent % tabSize + tabSize;
		} else {
			break;
		}
		consoleObservableLogger.debug(`<<< Exiting computeIndentLevel(line=${line},tabSize=${tabSize})`);
		i++;
	}

	if (i === len) {
		return -1; // line only consists of whitespace
	}

	return indent;
}
