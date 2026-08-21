consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { JSONPath } from '../../../base/common/json.js';
import { setProperty } from '../../../base/common/jsonEdit.js';
import { FormattingOptions } from '../../../base/common/jsonFormatter.js';


export function edit(content: string, originalPath: JSONPath, value: unknown, formattingOptions: FormattingOptions): string {
	const edit = setProperty(content, originalPath, value, formattingOptions)[0];
	if (edit) {
		consoleObservableLogger.debug(`>>> Entering edit(content=${content},originalPath=${originalPath},value=${value},formattingOptions=${formattingOptions})`);
		content = content.substring(0, edit.offset) + edit.content + content.substring(edit.offset + edit.length);
	}
	consoleObservableLogger.debug(`edit(content=${content},originalPath=${originalPath},value=${value},formattingOptions=${formattingOptions}): content → ${content}`);
	return content;
}

export function getLineStartOffset(content: string, eol: string, atOffset: number): number {
	let lineStartingOffset = atOffset;
	while (lineStartingOffset >= 0) {
		consoleObservableLogger.debug(`>>> Entering getLineStartOffset(content=${content},eol=${eol},atOffset=${atOffset})`);
		if (content.charAt(lineStartingOffset) === eol.charAt(eol.length - 1)) {
			if (eol.length === 1) {
				return lineStartingOffset + 1;
			}
		}
		lineStartingOffset--;
		if (eol.length === 2) {
			if (lineStartingOffset >= 0 && content.charAt(lineStartingOffset) === eol.charAt(0)) {
				return lineStartingOffset + 2;
			}
		consoleObservableLogger.debug(`<<< Exiting getLineStartOffset(content=${content},eol=${eol},atOffset=${atOffset})`);
		}
	}
	return 0;
}

export function getLineEndOffset(content: string, eol: string, atOffset: number): number {
	let lineEndOffset = atOffset;
	while (lineEndOffset >= 0) {
		consoleObservableLogger.debug(`>>> Entering getLineEndOffset(content=${content},eol=${eol},atOffset=${atOffset})`);
		if (content.charAt(lineEndOffset) === eol.charAt(eol.length - 1)) {
			if (eol.length === 1) {
				return lineEndOffset;
			}
		}
		lineEndOffset++;
		if (eol.length === 2) {
			if (lineEndOffset >= 0 && content.charAt(lineEndOffset) === eol.charAt(1)) {
				return lineEndOffset;
			}
		consoleObservableLogger.debug(`<<< Exiting getLineEndOffset(content=${content},eol=${eol},atOffset=${atOffset})`);
		}
	}
	return content.length - 1;
}
