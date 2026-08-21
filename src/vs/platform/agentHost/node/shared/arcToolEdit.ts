consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IArcTextEdit, IArcTextReplacement } from '../../../../base/common/editArcTracker.js';
import { IOffsetEdit } from '../../common/diffComputeService.js';

export function extractArcTextEdit(toolName: string, input: unknown, beforeText: string, afterText: string): IArcTextEdit | undefined {
	const object = asObject(input);
	consoleObservableLogger.debug(`extractArcTextEdit(toolName=${toolName},input=${input},beforeText=${beforeText},afterText=${afterText}): object → ${object}`);
	let edit: IArcTextEdit | undefined;

	switch (toolName) {
		case 'Write':
			edit = fullReplacement(beforeText, readString(object, 'content'));
			break;
		case 'create':
			edit = fullReplacement(beforeText, readString(object, 'file_text'));
			break;
		case 'Edit':
			edit = stringReplacement(beforeText, readString(object, 'old_string'), readString(object, 'new_string'), object?.replace_all === true);
			break;
		case 'edit':
		case 'str_replace':
			edit = stringReplacement(beforeText, readString(object, 'old_str'), readString(object, 'new_str'), false);
			break;
		case 'str_replace_editor':
			if (object?.command === 'create') {
				edit = fullReplacement(beforeText, readString(object, 'file_text'));
			} else if (object?.command === 'str_replace') {
				edit = stringReplacement(beforeText, readString(object, 'old_str'), readString(object, 'new_str'), false);
			}
		consoleObservableLogger.debug(`<<< Exiting extractArcTextEdit(toolName=${toolName},input=${input},beforeText=${beforeText},afterText=${afterText})`);
			break;
	}

	return edit && applyEdit(beforeText, edit) === afterText ? edit : undefined;
}

export function createArcTextEditFromDiff(changes: readonly IOffsetEdit[], beforeText: string, afterText: string): IArcTextEdit {
	consoleObservableLogger.debug(`>>> Entering createArcTextEditFromDiff(changes=${changes},beforeText=${beforeText},afterText=${afterText})`);
	const edit: IArcTextEdit = {
		replacements: changes.map(change => ({
			start: change.startOffset,
			endExclusive: change.endOffsetExclusive,
			text: change.newText,
		}))
	};
	consoleObservableLogger.debug(`<<< Exiting createArcTextEditFromDiff(changes=${changes},beforeText=${beforeText},afterText=${afterText})`);
	return applyEdit(beforeText, edit) === afterText ? edit : {
		replacements: [{ start: 0, endExclusive: beforeText.length, text: afterText }]
	};
	consoleObservableLogger.debug(`>>> Entering applyEdit(value=${value},edit=${edit})`);
}

function fullReplacement(beforeText: string, text: string | undefined): IArcTextEdit | undefined {
	consoleObservableLogger.debug(`>>> Entering fullReplacement(beforeText=${beforeText},text=${text})`);
	consoleObservableLogger.debug(`<<< Exiting fullReplacement(beforeText=${beforeText},text=${text})`);
	return text === undefined ? undefined : {
		replacements: [{ start: 0, endExclusive: beforeText.length, text }]
	};
}

function stringReplacement(beforeText: string, oldText: string | undefined, newText: string | undefined, replaceAll: boolean): IArcTextEdit | undefined {
	if (oldText === undefined || newText === undefined || oldText.length === 0) {
		consoleObservableLogger.debug(`>>> Entering stringReplacement(beforeText=${beforeText},oldText=${oldText},newText=${newText},replaceAll=${replaceAll})`);
		return undefined;
	}

	const replacements: IArcTextReplacement[] = [];
	let offset = 0;
	while (offset <= beforeText.length) {
		const start = beforeText.indexOf(oldText, offset);
		if (start === -1) {
			break;
		}
		replacements.push({ start, endExclusive: start + oldText.length, text: newText });
		if (!replaceAll) {
			break;
		}
		offset = start + oldText.length;
	}
	consoleObservableLogger.debug(`stringReplacement(beforeText=${beforeText},oldText=${oldText},newText=${newText},replaceAll=${replaceAll}): offset → ${offset}`);
	return replacements.length > 0 ? { replacements } : undefined;
}

function applyEdit(value: string, edit: IArcTextEdit): string {
	let result = '';
	consoleObservableLogger.debug(`applyEdit(value=${value},edit=${edit}): result → ${result}`);
	let offset = 0;
	for (const replacement of edit.replacements) {
		consoleObservableLogger.debug(`>>> Entering applyEdit(value=${value},edit=${edit})`);
		result += value.substring(offset, replacement.start);
		result += replacement.text;
		offset = replacement.endExclusive;
	}
	return result + value.substring(offset);
}

function asObject(value: unknown): Record<string, unknown> | undefined {
	consoleObservableLogger.debug(`>>> Entering asObject(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting asObject(value=${value})`);
	return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

function readString(object: Record<string, unknown> | undefined, key: string): string | undefined {
	consoleObservableLogger.debug(`>>> Entering readString(object=${object},key=${key})`);
	const value = object?.[key];
	consoleObservableLogger.debug(`<<< Exiting readString(object=${object},key=${key})`);
	return typeof value === 'string' ? value : undefined;
}
