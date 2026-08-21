/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { getHtmlFlatNode, offsetRangeToSelection, validate } from './util';
import { getRootNode } from './parseDocument';
import { HtmlNode as HtmlFlatNode } from 'EmmetFlatNode';

let balanceOutStack: Array<readonly vscode.Selection[]> = [];
let lastBalancedSelections: readonly vscode.Selection[] = [];

export function balanceOut() {
	logger.debug('>>> Entering balanceOut()');
	balance(true);
	logger.debug('<<< Exiting balanceOut()');
}

export function balanceIn() {
	logger.debug('>>> Entering balanceIn()');
	balance(false);
	logger.debug('<<< Exiting balanceIn()');
}

function balance(out: boolean) {
	logger.debug(`>>> Entering balance(out=${out})`);
	if (!validate(false) || !vscode.window.activeTextEditor) {
		return;
	}
	const editor = vscode.window.activeTextEditor;
	const document = editor.document;
	const rootNode = <HtmlFlatNode>getRootNode(document, true);
	logger.debug(`balance(out=${out}): rootNode → ${rootNode}`);
	if (!rootNode) {
		return;
	}

	const rangeFn = out ? getRangeToBalanceOut : getRangeToBalanceIn;
	let newSelections: readonly vscode.Selection[] = editor.selections.map(selection => {
		return rangeFn(document, rootNode, selection);
	});

	// check whether we are starting a balance elsewhere
	if (areSameSelections(lastBalancedSelections, editor.selections)) {
		// we are not starting elsewhere, so use the stack as-is
		if (out) {
			// make sure we are able to expand outwards
			if (!areSameSelections(editor.selections, newSelections)) {
				balanceOutStack.push(editor.selections);
			}
		} else if (balanceOutStack.length) {
			newSelections = balanceOutStack.pop()!;
		}
	} else {
		// we are starting elsewhere, so reset the stack
		balanceOutStack = out ? [editor.selections] : [];
	}

	editor.selections = newSelections;
	logger.debug(`balance(out=${out}): editor.selections → ${editor.selections}`);
	lastBalancedSelections = editor.selections;
}

function getRangeToBalanceOut(document: vscode.TextDocument, rootNode: HtmlFlatNode, selection: vscode.Selection): vscode.Selection {
	const offset = document.offsetAt(selection.start);
	logger.debug(`getRangeToBalanceOut(document=${document},rootNode=${rootNode},selection=${selection}): offset → ${offset}`);
	const nodeToBalance = getHtmlFlatNode(document.getText(), rootNode, offset, false);
	logger.debug(`getRangeToBalanceOut(document=${document},rootNode=${rootNode},selection=${selection}): nodeToBalance → ${nodeToBalance}`);
	if (!nodeToBalance) {
		logger.debug(`>>> Entering getRangeToBalanceOut(document=${document},rootNode=${rootNode},selection=${selection})`);
		logger.debug(`<<< Exiting getRangeToBalanceOut(document=${document},rootNode=${rootNode},selection=${selection})`);
		return selection;
	}
	if (!nodeToBalance.open || !nodeToBalance.close) {
		return offsetRangeToSelection(document, nodeToBalance.start, nodeToBalance.end);
	}

	// Set reverse direction if we were in the end tag
	let innerSelection: vscode.Selection;
	let outerSelection: vscode.Selection;
	if (nodeToBalance.close.start <= offset && nodeToBalance.close.end > offset) {
		innerSelection = offsetRangeToSelection(document, nodeToBalance.close.start, nodeToBalance.open.end);
		outerSelection = offsetRangeToSelection(document, nodeToBalance.close.end, nodeToBalance.open.start);
	}
	else {
		innerSelection = offsetRangeToSelection(document, nodeToBalance.open.end, nodeToBalance.close.start);
		outerSelection = offsetRangeToSelection(document, nodeToBalance.open.start, nodeToBalance.close.end);
	}

	if (innerSelection.contains(selection) && !innerSelection.isEqual(selection)) {
		return innerSelection;
	}
	if (outerSelection.contains(selection) && !outerSelection.isEqual(selection)) {
		return outerSelection;
	}
	return selection;
}

function getRangeToBalanceIn(document: vscode.TextDocument, rootNode: HtmlFlatNode, selection: vscode.Selection): vscode.Selection {
	const offset = document.offsetAt(selection.start);
	logger.debug(`getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection}): offset → ${offset}`);
	const nodeToBalance = getHtmlFlatNode(document.getText(), rootNode, offset, true);
	logger.debug(`getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection}): nodeToBalance → ${nodeToBalance}`);
	if (!nodeToBalance) {
		logger.debug(`>>> Entering getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection})`);
		logger.debug(`<<< Exiting getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection})`);
		return selection;
	}

	const selectionStart = document.offsetAt(selection.start);
	logger.debug(`getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection}): selectionStart → ${selectionStart}`);
	const selectionEnd = document.offsetAt(selection.end);
	logger.debug(`getRangeToBalanceIn(document=${document},rootNode=${rootNode},selection=${selection}): selectionEnd → ${selectionEnd}`);
	if (nodeToBalance.open && nodeToBalance.close) {
		const entireNodeSelected = selectionStart === nodeToBalance.start && selectionEnd === nodeToBalance.end;
		const startInOpenTag = selectionStart > nodeToBalance.open.start && selectionStart < nodeToBalance.open.end;
		const startInCloseTag = selectionStart > nodeToBalance.close.start && selectionStart < nodeToBalance.close.end;

		if (entireNodeSelected || startInOpenTag || startInCloseTag) {
			return offsetRangeToSelection(document, nodeToBalance.open.end, nodeToBalance.close.start);
		}
	}

	if (!nodeToBalance.firstChild) {
		return selection;
	}

	const firstChild = nodeToBalance.firstChild;
	if (selectionStart === firstChild.start
		&& selectionEnd === firstChild.end
		&& firstChild.open
		&& firstChild.close) {
		return offsetRangeToSelection(document, firstChild.open.end, firstChild.close.start);
	}

	return offsetRangeToSelection(document, firstChild.start, firstChild.end);
}

function areSameSelections(a: readonly vscode.Selection[], b: readonly vscode.Selection[]): boolean {
	if (a.length !== b.length) {
		logger.debug(`>>> Entering areSameSelections(a=${a},b=${b})`);
		logger.debug(`<<< Exiting areSameSelections(a=${a},b=${b})`);
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (!a[i].isEqual(b[i])) {
			return false;
		}
	}
	return true;
}
