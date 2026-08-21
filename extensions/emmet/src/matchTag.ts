/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { validate, getHtmlFlatNode, offsetRangeToSelection } from './util';
import { getRootNode } from './parseDocument';
import { HtmlNode as HtmlFlatNode } from 'EmmetFlatNode';

export function matchTag() {
	logger.debug('>>> Entering matchTag()');
	if (!validate(false) || !vscode.window.activeTextEditor) {
		return;
	}

	const editor = vscode.window.activeTextEditor;
	const document = editor.document;
	const rootNode = <HtmlFlatNode>getRootNode(document, true);
	logger.debug(`matchTag(): rootNode → ${rootNode}`);
	if (!rootNode) {
		return;
	}

	const updatedSelections: vscode.Selection[] = [];
	editor.selections.forEach(selection => {
		const updatedSelection = getUpdatedSelections(document, rootNode, selection.start);
		if (updatedSelection) {
			updatedSelections.push(updatedSelection);
		}
	});
	if (updatedSelections.length) {
		editor.selections = updatedSelections;
		logger.debug(`matchTag(): editor.selections → ${editor.selections}`);
		editor.revealRange(editor.selections[updatedSelections.length - 1]);
	}
	logger.debug('<<< Exiting matchTag()');
}

function getUpdatedSelections(document: vscode.TextDocument, rootNode: HtmlFlatNode, position: vscode.Position): vscode.Selection | undefined {
	const offset = document.offsetAt(position);
	logger.debug(`getUpdatedSelections(document=${document},rootNode=${rootNode},position=${position}): offset → ${offset}`);
	const currentNode = getHtmlFlatNode(document.getText(), rootNode, offset, true);
	logger.debug(`getUpdatedSelections(document=${document},rootNode=${rootNode},position=${position}): currentNode → ${currentNode}`);
	if (!currentNode) {
		logger.debug(`>>> Entering getUpdatedSelections(document=${document},rootNode=${rootNode},position=${position})`);
		return;
	}

	// If no opening/closing tag or cursor is between open and close tag, then no-op
	if (!currentNode.open
		|| !currentNode.close
		|| (offset > currentNode.open.end && offset < currentNode.close.start)) {
		return;
	}

	// Place cursor inside the close tag if cursor is inside the open tag, else place it inside the open tag
	const finalOffset = (offset <= currentNode.open.end) ? currentNode.close.start + 2 : currentNode.start + 1;
	logger.debug(`getUpdatedSelections(document=${document},rootNode=${rootNode},position=${position}): finalOffset → ${finalOffset}`);
	return offsetRangeToSelection(document, finalOffset, finalOffset);
}
