/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { Node } from 'EmmetFlatNode';
import { getFlatNode, offsetRangeToVsRange, validate } from './util';
import { getRootNode } from './parseDocument';

export function mergeLines() {
	logger.debug('>>> Entering mergeLines()');
	if (!validate(false) || !vscode.window.activeTextEditor) {
		return;
	}

	const editor = vscode.window.activeTextEditor;

	const rootNode = getRootNode(editor.document, true);
	logger.debug(`mergeLines(): rootNode → ${rootNode}`);
	if (!rootNode) {
		return;
	}

	return editor.edit(editBuilder => {
		Array.from(editor.selections).reverse().forEach(selection => {
			const textEdit = getRangesToReplace(editor.document, selection, rootNode);
			if (textEdit) {
				editBuilder.replace(textEdit.range, textEdit.newText);
			}
		});
	});
	logger.debug('<<< Exiting mergeLines()');
}

function getRangesToReplace(document: vscode.TextDocument, selection: vscode.Selection, rootNode: Node): vscode.TextEdit | undefined {
	let startNodeToUpdate: Node | undefined;
	let endNodeToUpdate: Node | undefined;

	const selectionStart = document.offsetAt(selection.start);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): selectionStart → ${selectionStart}`);
	const selectionEnd = document.offsetAt(selection.end);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): selectionEnd → ${selectionEnd}`);
	if (selection.isEmpty) {
		logger.debug(`>>> Entering getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode})`);
		logger.debug(`<<< Exiting getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode})`);
		startNodeToUpdate = endNodeToUpdate = getFlatNode(rootNode, selectionStart, true);
	} else {
		startNodeToUpdate = getFlatNode(rootNode, selectionStart, true);
		endNodeToUpdate = getFlatNode(rootNode, selectionEnd, true);
	}

	if (!startNodeToUpdate || !endNodeToUpdate) {
		return;
	}

	const startPos = document.positionAt(startNodeToUpdate.start);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): startPos → ${startPos}`);
	const startLine = startPos.line;
	const startChar = startPos.character;
	const endPos = document.positionAt(endNodeToUpdate.end);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): endPos → ${endPos}`);
	const endLine = endPos.line;
	if (startLine === endLine) {
		return;
	}

	const rangeToReplace = offsetRangeToVsRange(document, startNodeToUpdate.start, endNodeToUpdate.end);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): rangeToReplace → ${rangeToReplace}`);
	let textToReplaceWith = document.lineAt(startLine).text.substr(startChar);
	logger.debug(`getRangesToReplace(document=${document},selection=${selection},rootNode=${rootNode}): textToReplaceWith → ${textToReplaceWith}`);
	for (let i = startLine + 1; i <= endLine; i++) {
		textToReplaceWith += document.lineAt(i).text.trim();
	}

	return new vscode.TextEdit(rangeToReplace, textToReplaceWith);
}
