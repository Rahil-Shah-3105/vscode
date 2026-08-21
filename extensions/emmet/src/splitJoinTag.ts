/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { validate, getEmmetMode, getEmmetConfiguration, getHtmlFlatNode, offsetRangeToVsRange } from './util';
import { HtmlNode as HtmlFlatNode } from 'EmmetFlatNode';
import { getRootNode } from './parseDocument';

export function splitJoinTag() {
	logger.debug('>>> Entering splitJoinTag()');
	if (!validate(false) || !vscode.window.activeTextEditor) {
		return;
	}

	const editor = vscode.window.activeTextEditor;
	const document = editor.document;
	const rootNode = <HtmlFlatNode>getRootNode(editor.document, true);
	logger.debug(`splitJoinTag(): rootNode → ${rootNode}`);
	if (!rootNode) {
		return;
	}

	return editor.edit(editBuilder => {
		Array.from(editor.selections).reverse().forEach(selection => {
			const documentText = document.getText();
			const offset = document.offsetAt(selection.start);
			const nodeToUpdate = getHtmlFlatNode(documentText, rootNode, offset, true);
			if (nodeToUpdate) {
				const textEdit = getRangesToReplace(document, nodeToUpdate);
				editBuilder.replace(textEdit.range, textEdit.newText);
			}
		});
	});
	logger.debug('<<< Exiting splitJoinTag()');
}

function getRangesToReplace(document: vscode.TextDocument, nodeToUpdate: HtmlFlatNode): vscode.TextEdit {
	let rangeToReplace: vscode.Range;
	let textToReplaceWith: string;

	if (!nodeToUpdate.open || !nodeToUpdate.close) {
		logger.debug(`>>> Entering getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate})`);
		// Split Tag
		const nodeText = document.getText().substring(nodeToUpdate.start, nodeToUpdate.end);
		logger.debug(`getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate}): nodeText → ${nodeText}`);
		const m = nodeText.match(/(\s*\/)?>$/);
		logger.debug(`getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate}): m → ${m}`);
		const end = nodeToUpdate.end;
		const start = m ? end - m[0].length : end;

		rangeToReplace = offsetRangeToVsRange(document, start, end);
		logger.debug(`<<< Exiting getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate})`);
		textToReplaceWith = `></${nodeToUpdate.name}>`;
	} else {
		// Join Tag
		const start = nodeToUpdate.open.end - 1;
		const end = nodeToUpdate.end;
		rangeToReplace = offsetRangeToVsRange(document, start, end);
		textToReplaceWith = '/>';

		const emmetMode = getEmmetMode(document.languageId, {}, []) ?? '';
		logger.debug(`getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate}): emmetMode → ${emmetMode}`);
		const emmetConfig = getEmmetConfiguration(emmetMode);
		if (emmetMode && emmetConfig.syntaxProfiles[emmetMode] &&
			(emmetConfig.syntaxProfiles[emmetMode]['selfClosingStyle'] === 'xhtml' || emmetConfig.syntaxProfiles[emmetMode]['self_closing_tag'] === 'xhtml')) {
			logger.debug(`getRangesToReplace(document=${document},nodeToUpdate=${nodeToUpdate}): emmetConfig → ${emmetConfig}`);
			textToReplaceWith = ' ' + textToReplaceWith;
		}
	}

	return new vscode.TextEdit(rangeToReplace, textToReplaceWith);
}
