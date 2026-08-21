/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { getHtmlFlatNode, validate } from './util';
import { HtmlNode as HtmlFlatNode } from 'EmmetFlatNode';
import { getRootNode } from './parseDocument';

interface TagRange {
	name: string;
	range: vscode.Range;
}

export async function updateTag(tagName: string | undefined): Promise<boolean | undefined> {
	if (!validate(false) || !vscode.window.activeTextEditor) {
		logger.debug(`>>> Entering updateTag(tagName=${tagName})`);
		logger.debug(`<<< Exiting updateTag(tagName=${tagName})`);
		return;
	}

	const editor = vscode.window.activeTextEditor;
	const document = editor.document;
	const rootNode = <HtmlFlatNode>getRootNode(document, true);
	logger.debug(`updateTag(tagName=${tagName}): rootNode → ${rootNode}`);
	if (!rootNode) {
		return;
	}

	const rangesToUpdate = editor.selections
		.reduceRight<TagRange[]>((prev, selection) =>
			prev.concat(getRangesToUpdate(document, selection, rootNode)), []);
	if (!rangesToUpdate.length) {
		return;
	}
	const firstTagName = rangesToUpdate[0].name;
	const tagNamesAreEqual = rangesToUpdate.every(range => range.name === firstTagName);
	logger.debug(`updateTag(tagName=${tagName}): tagNamesAreEqual → ${tagNamesAreEqual}`);

	if (tagName === undefined) {
		tagName = await vscode.window.showInputBox({
			prompt: 'Enter Tag',
			value: tagNamesAreEqual ? firstTagName : undefined
		});

		// TODO: Accept fragments for JSX and TSX
		if (!tagName) {
			return false;
		}
	}

	return editor.edit(editBuilder => {
		rangesToUpdate.forEach(tagRange => {
			editBuilder.replace(tagRange.range, tagName!);
		});
	});
}

function getRangesFromNode(node: HtmlFlatNode, document: vscode.TextDocument): TagRange[] {
	const ranges: TagRange[] = [];
	if (node.open) {
		logger.debug(`>>> Entering getRangesFromNode(node=${node},document=${document})`);
		const start = document.positionAt(node.open.start);
		ranges.push({
			name: node.name,
			range: new vscode.Range(start.translate(0, 1), start.translate(0, 1).translate(0, node.name.length))
		});
	}
	if (node.close) {
		const endTagStart = document.positionAt(node.close.start);
		logger.debug(`getRangesFromNode(node=${node},document=${document}): endTagStart → ${endTagStart}`);
		const end = document.positionAt(node.close.end);
		ranges.push({
			name: node.name,
			range: new vscode.Range(endTagStart.translate(0, 2), end.translate(0, -1))
		});
	}
	return ranges;
}

function getRangesToUpdate(document: vscode.TextDocument, selection: vscode.Selection, rootNode: HtmlFlatNode): TagRange[] {
	const documentText = document.getText();
	logger.debug(`getRangesToUpdate(document=${document},selection=${selection},rootNode=${rootNode}): documentText → ${documentText}`);
	const offset = document.offsetAt(selection.start);
	logger.debug(`getRangesToUpdate(document=${document},selection=${selection},rootNode=${rootNode}): offset → ${offset}`);
	const nodeToUpdate = getHtmlFlatNode(documentText, rootNode, offset, true);
	if (!nodeToUpdate) {
		logger.debug(`>>> Entering getRangesToUpdate(document=${document},selection=${selection},rootNode=${rootNode})`);
		return [];
	}
	return getRangesFromNode(nodeToUpdate, document);
}
