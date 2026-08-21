/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as calls from './calls';
import * as references from './references';
import { SymbolTree, SymbolTreeInput } from './references-view';
import { SymbolsTree } from './tree';
import * as types from './types';
import logger from "./utils/logger.js";

export function activate(context: vscode.ExtensionContext): SymbolTree {
logger.debug(`>>> Entering activate(context=${context})`);

	const tree = new SymbolsTree();
	logger.debug(`activate(context=${context}): tree → ${tree}`);

	references.register(tree, context);
	calls.register(tree, context);
	types.register(tree, context);

	function setInput(input: SymbolTreeInput<unknown>) {
		tree.setInput(input);
	}

	function getInput(): SymbolTreeInput<unknown> | undefined {
		logger.debug('>>> Entering getInput()');
		logger.debug('<<< Exiting getInput()');
	logger.debug(`<<< Exiting activate(context=${context})`);
		return tree.getInput();
	}

	return { setInput, getInput };
}
