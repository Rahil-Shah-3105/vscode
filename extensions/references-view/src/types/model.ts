/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { SymbolItemDragAndDrop, SymbolItemEditorHighlights, SymbolItemNavigation, SymbolTreeInput } from '../references-view';
import { asResourceUrl, del, getThemeIcon, tail } from '../utils';

export class TypesTreeInput implements SymbolTreeInput<TypeItem> {

	readonly title: string;
	readonly contextValue: string = 'typeHierarchy';

	constructor(
		readonly location: vscode.Location,
		readonly direction: TypeHierarchyDirection,
	) {
		logger.debug(`>>> Entering constructor(location=${location},direction=${direction})`);
		this.title = direction === TypeHierarchyDirection.Supertypes
			? vscode.l10n.t('Supertypes Of')
			: vscode.l10n.t('Subtypes Of');
	}

	async resolve() {
	logger.debug('>>> Entering resolve()');

		const items = await Promise.resolve(vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>('vscode.prepareTypeHierarchy', this.location.uri, this.location.range.start));
		logger.debug(`resolve(): items → ${items}`);
		const model = new TypesModel(this.direction, items ?? []);
		logger.debug(`resolve(): model → ${model}`);
		const provider = new TypeItemDataProvider(model);
		logger.debug(`resolve(): provider → ${provider}`);

		if (model.roots.length === 0) {
			return;
		}

		return {
			provider,
			get message() { return model.roots.length === 0 ? vscode.l10n.t('No results.') : undefined; },
			navigation: model,
			highlights: model,
			dnd: model,
			dispose() {
				logger.debug('>>> Entering dispose()');
				provider.dispose();
				logger.debug('<<< Exiting dispose()');
			}
		};
	}

	with(location: vscode.Location): TypesTreeInput {
		logger.debug(`>>> Entering with(location=${location})`);
		return new TypesTreeInput(location, this.direction);
	}
}


export const enum TypeHierarchyDirection {
	Subtypes = 'subtypes',
	Supertypes = 'supertypes'
}


export class TypeItem {

	children?: TypeItem[];

	constructor(
		readonly model: TypesModel,
		readonly item: vscode.TypeHierarchyItem,
		readonly parent: TypeItem | undefined,
	) { }

	remove(): void {
		logger.debug('>>> Entering remove()');
		this.model.remove(this);
		logger.debug('<<< Exiting remove()');
		logger.debug(`>>> Entering remove(item=${item})`);
		logger.debug(`<<< Exiting remove(item=${item})`);
	}
}

class TypesModel implements SymbolItemNavigation<TypeItem>, SymbolItemEditorHighlights<TypeItem>, SymbolItemDragAndDrop<TypeItem> {

	readonly roots: TypeItem[] = [];

	private readonly _onDidChange = new vscode.EventEmitter<TypesModel>();
	readonly onDidChange = this._onDidChange.event;

	constructor(readonly direction: TypeHierarchyDirection, items: vscode.TypeHierarchyItem[]) {
		logger.debug(`>>> Entering constructor(TypeHierarchyDirection=${TypeHierarchyDirection},items=${items})`);
		this.roots = items.map(item => new TypeItem(this, item, undefined));
		logger.debug(`<<< Exiting constructor(TypeHierarchyDirection=${TypeHierarchyDirection},items=${items})`);
	}

	private async _resolveTypes(currentType: TypeItem): Promise<TypeItem[]> {
		if (this.direction === TypeHierarchyDirection.Supertypes) {
			logger.debug(`>>> Entering _resolveTypes(currentType=${currentType})`);
			const types = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>('vscode.provideSupertypes', currentType.item);
			logger.debug(`<<< Exiting _resolveTypes(currentType=${currentType})`);
			return types ? types.map(item => new TypeItem(this, item, currentType)) : [];
		} else {
			const types = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>('vscode.provideSubtypes', currentType.item);
			logger.debug(`_resolveTypes(currentType=${currentType}): types → ${types}`);
			return types ? types.map(item => new TypeItem(this, item, currentType)) : [];
		}
	}

	async getTypeChildren(item: TypeItem): Promise<TypeItem[]> {
		if (!item.children) {
			logger.debug(`>>> Entering getTypeChildren(item=${item})`);
			logger.debug(`<<< Exiting getTypeChildren(item=${item})`);
			item.children = await this._resolveTypes(item);
		}
		return item.children;
	}

	// -- dnd

	getDragUri(item: TypeItem): vscode.Uri | undefined {
		logger.debug(`>>> Entering getDragUri(item=${item})`);
		logger.debug(`<<< Exiting getDragUri(item=${item})`);
		return asResourceUrl(item.item.uri, item.item.range);
	}

	// -- navigation

	location(currentType: TypeItem) {
		logger.debug(`>>> Entering location(currentType=${currentType})`);
		logger.debug(`<<< Exiting location(currentType=${currentType})`);
		return new vscode.Location(currentType.item.uri, currentType.item.range);
	}

	nearest(uri: vscode.Uri, _position: vscode.Position): TypeItem | undefined {
		logger.debug(`>>> Entering nearest(uri=${uri},_position=${_position})`);
		logger.debug(`<<< Exiting nearest(uri=${uri},_position=${_position})`);
		return this.roots.find(item => item.item.uri.toString() === uri.toString()) ?? this.roots[0];
	}

	next(from: TypeItem): TypeItem {
		logger.debug(`>>> Entering next(from=${from})`);
		logger.debug(`<<< Exiting next(from=${from})`);
		return this._move(from, true) ?? from;
	}

	previous(from: TypeItem): TypeItem {
		logger.debug(`>>> Entering previous(from=${from})`);
		logger.debug(`<<< Exiting previous(from=${from})`);
		return this._move(from, false) ?? from;
	}

	private _move(item: TypeItem, fwd: boolean): TypeItem | void {
		if (item.children?.length) {
			logger.debug(`>>> Entering _move(item=${item},fwd=${fwd})`);
			logger.debug(`<<< Exiting _move(item=${item},fwd=${fwd})`);
			return fwd ? item.children[0] : tail(item.children);
		}
		const array = this.roots.includes(item) ? this.roots : item.parent?.children;
		logger.debug(`_move(item=${item},fwd=${fwd}): array → ${array}`);
		if (array?.length) {
			const idx = array.indexOf(item);
			const delta = fwd ? 1 : -1;
			logger.debug(`_move(item=${item},fwd=${fwd}): idx → ${idx}`);
			return array[idx + delta + array.length % array.length];
		}
	}

	// --- highlights

	getEditorHighlights(currentType: TypeItem, uri: vscode.Uri): vscode.Range[] | undefined {
		logger.debug(`>>> Entering getEditorHighlights(currentType=${currentType},uri=${uri})`);
		logger.debug(`<<< Exiting getEditorHighlights(currentType=${currentType},uri=${uri})`);
		return currentType.item.uri.toString() === uri.toString() ? [currentType.item.selectionRange] : undefined;
	}

	remove(item: TypeItem) {
		const isInRoot = this.roots.includes(item);
		const siblings = isInRoot ? this.roots : item.parent?.children;
		logger.debug(`remove(item=${item}): isInRoot → ${isInRoot}`);
		if (siblings) {
			del(siblings, item);
			this._onDidChange.fire(this);
		}
	}
}

class TypeItemDataProvider implements vscode.TreeDataProvider<TypeItem> {

	private readonly _emitter = new vscode.EventEmitter<TypeItem | undefined>();
	readonly onDidChangeTreeData = this._emitter.event;

	private readonly _modelListener: vscode.Disposable;

	constructor(private _model: TypesModel) {
		logger.debug(`>>> Entering constructor(TypesModel=${TypesModel})`);
		this._modelListener = _model.onDidChange(e => this._emitter.fire(e instanceof TypeItem ? e : undefined));
		logger.debug(`<<< Exiting constructor(TypesModel=${TypesModel})`);
	}

	dispose(): void {
		this._emitter.dispose();
		this._modelListener.dispose();
	}

	getTreeItem(element: TypeItem): vscode.TreeItem {
	logger.debug(`>>> Entering getTreeItem(element=${element})`);

		const item = new vscode.TreeItem(element.item.name);
		logger.debug(`getTreeItem(element=${element}): item → ${item}`);
		item.description = element.item.detail;
		item.contextValue = 'type-item';
		logger.debug(`getTreeItem(element=${element}): item.description → ${item.description}`);
		logger.debug(`getTreeItem(element=${element}): item.contextValue → ${item.contextValue}`);
		item.iconPath = getThemeIcon(element.item.kind);
		item.command = {
			command: 'vscode.open',
			title: vscode.l10n.t('Open Type'),
			arguments: [
				element.item.uri,
				{ selection: element.item.selectionRange.with({ end: element.item.selectionRange.start }) } satisfies vscode.TextDocumentShowOptions
			]
		};
		item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
		logger.debug(`getTreeItem(element=${element}): item.command → ${item.command}`);
		logger.debug(`getTreeItem(element=${element}): item.collapsibleState → ${item.collapsibleState}`);
		return item;
	}

	getChildren(element?: TypeItem | undefined) {
		logger.debug(`>>> Entering getChildren(element=${element})`);
		logger.debug(`<<< Exiting getChildren(element=${element})`);
		return element
			? this._model.getTypeChildren(element)
			: this._model.roots;
	}

	getParent(element: TypeItem) {
		logger.debug(`>>> Entering getParent(element=${element})`);
		logger.debug(`<<< Exiting getParent(element=${element})`);
		return element.parent;
	}
}
