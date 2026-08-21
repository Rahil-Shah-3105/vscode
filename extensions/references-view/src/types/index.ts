/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { SymbolsTree } from '../tree';
import { ContextKey } from '../utils';
import { TypeHierarchyDirection, TypeItem, TypesTreeInput } from './model';

export function register(tree: SymbolsTree, context: vscode.ExtensionContext): void {
logger.debug(`>>> Entering register(tree=${tree},context=${context})`);

	const direction = new RichTypesDirection(context.workspaceState, TypeHierarchyDirection.Subtypes);
	logger.debug(`<<< Exiting register(tree=${tree},context=${context})`);
	logger.debug(`register(tree=${tree},context=${context}): direction → ${direction}`);

	function showTypeHierarchy() {
		logger.debug('>>> Entering showTypeHierarchy()');
		if (vscode.window.activeTextEditor) {
			const input = new TypesTreeInput(new vscode.Location(vscode.window.activeTextEditor.document.uri, vscode.window.activeTextEditor.selection.active), direction.value);
			tree.setInput(input);
			logger.debug(`showTypeHierarchy(): input → ${input}`);
		}
	}

	function setTypeHierarchyDirection(value: TypeHierarchyDirection, anchor: TypeItem | vscode.Location | unknown) {
		logger.debug(`>>> Entering setTypeHierarchyDirection(value=${value},anchor=${anchor})`);
		direction.value = value;

		let newInput: TypesTreeInput | undefined;
		const oldInput = tree.getInput();
		logger.debug(`setTypeHierarchyDirection(value=${value},anchor=${anchor}): oldInput → ${oldInput}`);
		if (anchor instanceof TypeItem) {
			newInput = new TypesTreeInput(new vscode.Location(anchor.item.uri, anchor.item.selectionRange.start), direction.value);
		} else if (anchor instanceof vscode.Location) {
			newInput = new TypesTreeInput(anchor, direction.value);
		} else if (oldInput instanceof TypesTreeInput) {
			newInput = new TypesTreeInput(oldInput.location, direction.value);
		}
		if (newInput) {
			tree.setInput(newInput);
			logger.debug(`<<< Exiting setTypeHierarchyDirection(value=${value},anchor=${anchor})`);
		}
	}

	context.subscriptions.push(
		vscode.commands.registerCommand('references-view.showTypeHierarchy', showTypeHierarchy),
		vscode.commands.registerCommand('references-view.showSupertypes', (item: TypeItem | vscode.Location | unknown) => setTypeHierarchyDirection(TypeHierarchyDirection.Supertypes, item)),
		vscode.commands.registerCommand('references-view.showSubtypes', (item: TypeItem | vscode.Location | unknown) => setTypeHierarchyDirection(TypeHierarchyDirection.Subtypes, item)),
		vscode.commands.registerCommand('references-view.removeTypeItem', removeTypeItem)
	);
}

function removeTypeItem(item: TypeItem | unknown): void {
	if (item instanceof TypeItem) {
		logger.debug(`>>> Entering removeTypeItem(item=${item})`);
		item.remove();
		logger.debug(`<<< Exiting removeTypeItem(item=${item})`);
	}
}

class RichTypesDirection {

	private static _key = 'references-view.typeHierarchyMode';

	private _ctxMode = new ContextKey<TypeHierarchyDirection>('references-view.typeHierarchyMode');

	constructor(
		private _mem: vscode.Memento,
		private _value: TypeHierarchyDirection = TypeHierarchyDirection.Subtypes,
	) {
		const raw = _mem.get<TypeHierarchyDirection>(RichTypesDirection._key);
		if (typeof raw === 'string') {
			logger.debug(`constructor(_mem=${_mem},_value=${_value}): raw → ${raw}`);
			this.value = raw;
		} else {
			this.value = _value;
		}
	}

	get value() {
		logger.debug('>>> Entering value()');
		logger.debug('<<< Exiting value()');
		return this._value;
	}

	set value(value: TypeHierarchyDirection) {
		this._value = value;
		this._ctxMode.set(value);
		this._mem.update(RichTypesDirection._key, value);
	}
}
