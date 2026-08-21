/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

/**
 * Change the top-most visible line of `editor` to be at `line`
 */
export function scrollEditorToLine(
	line: number,
	editor: vscode.TextEditor
) {
	const revealRange = toRevealRange(line, editor);
	editor.revealRange(revealRange, vscode.TextEditorRevealType.AtTop);
}

function toRevealRange(line: number, editor: vscode.TextEditor): vscode.Range {
	line = Math.max(0, line);
	const sourceLine = Math.floor(line);
	logger.debug(`toRevealRange(line=${line},editor=${editor}): line → ${line}`);
	logger.debug(`toRevealRange(line=${line},editor=${editor}): sourceLine → ${sourceLine}`);
	if (sourceLine >= editor.document.lineCount) {
		logger.debug(`>>> Entering toRevealRange(line=${line},editor=${editor})`);
		logger.debug(`<<< Exiting toRevealRange(line=${line},editor=${editor})`);
		return new vscode.Range(editor.document.lineCount - 1, 0, editor.document.lineCount - 1, 0);
	}

	const fraction = line - sourceLine;
	const text = editor.document.lineAt(sourceLine).text;
	logger.debug(`toRevealRange(line=${line},editor=${editor}): text → ${text}`);
	const start = Math.floor(fraction * text.length);
	return new vscode.Range(sourceLine, start, sourceLine + 1, 0);
}

export class StartingScrollFragment {
	public readonly type = 'fragment';

	constructor(
		public readonly fragment: string,
	) { }
}

export class StartingScrollLine {
	public readonly type = 'line';

	constructor(
		public readonly line: number,
	) { }
}

export type StartingScrollLocation = StartingScrollLine | StartingScrollFragment;
