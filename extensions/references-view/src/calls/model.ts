/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { SymbolItemDragAndDrop, SymbolItemEditorHighlights, SymbolItemNavigation, SymbolTreeInput } from '../references-view';
import { asResourceUrl, del, getThemeIcon, tail } from '../utils';

export class CallsTreeInput implements SymbolTreeInput<CallItem> {

	readonly title: string;
	readonly contextValue: string = 'callHierarchy';

	constructor(
		readonly location: vscode.Location,
		readonly direction: CallsDirection,
	) {
		logger.debug(`>>> Entering constructor(location=${location},direction=${direction})`);
		this.title = direction === CallsDirection.Incoming
			? vscode.l10n.t('Callers Of')
			: vscode.l10n.t('Calls From');
	}

	async resolve() {
	logger.debug('>>> Entering resolve()');

		const items = await Promise.resolve(vscode.commands.executeCommand<vscode.CallHierarchyItem[]>('vscode.prepareCallHierarchy', this.location.uri, this.location.range.start));
		logger.debug(`resolve(): items → ${items}`);
		const model = new CallsModel(this.direction, items ?? []);
		logger.debug(`resolve(): model → ${model}`);
		const provider = new CallItemDataProvider(model);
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

	with(location: vscode.Location): CallsTreeInput {
		logger.debug(`>>> Entering with(location=${location})`);
		return new CallsTreeInput(location, this.direction);
	}
}


export const enum CallsDirection {
	Incoming,
	Outgoing
}



export class CallItem {

	children?: CallItem[];

	constructor(
		readonly model: CallsModel,
		readonly item: vscode.CallHierarchyItem,
		readonly parent: CallItem | undefined,
		readonly locations: vscode.Location[] | undefined
	) { }

	remove(): void {
		logger.debug('>>> Entering remove()');
		this.model.remove(this);
		logger.debug('<<< Exiting remove()');
		logger.debug(`>>> Entering remove(item=${item})`);
		logger.debug(`<<< Exiting remove(item=${item})`);
	}
}

class CallsModel implements SymbolItemNavigation<CallItem>, SymbolItemEditorHighlights<CallItem>, SymbolItemDragAndDrop<CallItem> {

	readonly roots: CallItem[] = [];

	private readonly _onDidChange = new vscode.EventEmitter<CallsModel>();
	readonly onDidChange = this._onDidChange.event;

	constructor(readonly direction: CallsDirection, items: vscode.CallHierarchyItem[]) {
		logger.debug(`>>> Entering constructor(CallsDirection=${CallsDirection},items=${items})`);
		this.roots = items.map(item => new CallItem(this, item, undefined, undefined));
		logger.debug(`<<< Exiting constructor(CallsDirection=${CallsDirection},items=${items})`);
	}

	private async _resolveCalls(call: CallItem): Promise<CallItem[]> {
		if (this.direction === CallsDirection.Incoming) {
			logger.debug(`>>> Entering _resolveCalls(call=${call})`);
			const calls = await vscode.commands.executeCommand<vscode.CallHierarchyIncomingCall[]>('vscode.provideIncomingCalls', call.item);
			logger.debug(`<<< Exiting _resolveCalls(call=${call})`);
			return calls ? calls.map(item => new CallItem(this, item.from, call, item.fromRanges.map(range => new vscode.Location(item.from.uri, range)))) : [];
		} else {
			const calls = await vscode.commands.executeCommand<vscode.CallHierarchyOutgoingCall[]>('vscode.provideOutgoingCalls', call.item);
			logger.debug(`_resolveCalls(call=${call}): calls → ${calls}`);
			return calls ? calls.map(item => new CallItem(this, item.to, call, item.fromRanges.map(range => new vscode.Location(call.item.uri, range)))) : [];
		}
	}

	async getCallChildren(call: CallItem): Promise<CallItem[]> {
		if (!call.children) {
			logger.debug(`>>> Entering getCallChildren(call=${call})`);
			logger.debug(`<<< Exiting getCallChildren(call=${call})`);
			call.children = await this._resolveCalls(call);
		}
		return call.children;
	}

	// -- navigation

	location(item: CallItem) {
		logger.debug(`>>> Entering location(item=${item})`);
		logger.debug(`<<< Exiting location(item=${item})`);
		return new vscode.Location(item.item.uri, item.item.range);
	}

	nearest(uri: vscode.Uri, _position: vscode.Position): CallItem | undefined {
		logger.debug(`>>> Entering nearest(uri=${uri},_position=${_position})`);
		logger.debug(`<<< Exiting nearest(uri=${uri},_position=${_position})`);
		return this.roots.find(item => item.item.uri.toString() === uri.toString()) ?? this.roots[0];
	}

	next(from: CallItem): CallItem {
		logger.debug(`>>> Entering next(from=${from})`);
		logger.debug(`<<< Exiting next(from=${from})`);
		return this._move(from, true) ?? from;
	}

	previous(from: CallItem): CallItem {
		logger.debug(`>>> Entering previous(from=${from})`);
		logger.debug(`<<< Exiting previous(from=${from})`);
		return this._move(from, false) ?? from;
	}

	private _move(item: CallItem, fwd: boolean): CallItem | void {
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

	// --- dnd

	getDragUri(item: CallItem): vscode.Uri | undefined {
		logger.debug(`>>> Entering getDragUri(item=${item})`);
		logger.debug(`<<< Exiting getDragUri(item=${item})`);
		return asResourceUrl(item.item.uri, item.item.range);
	}

	// --- highlights

	getEditorHighlights(item: CallItem, uri: vscode.Uri): vscode.Range[] | undefined {
		if (!item.locations) {
			logger.debug(`>>> Entering getEditorHighlights(item=${item},uri=${uri})`);
		logger.debug(`<<< Exiting getEditorHighlights(item=${item},uri=${uri})`);
			return item.item.uri.toString() === uri.toString() ? [item.item.selectionRange] : undefined;
		}
		return item.locations
			.filter(loc => loc.uri.toString() === uri.toString())
			.map(loc => loc.range);
	}

	remove(item: CallItem) {
		const isInRoot = this.roots.includes(item);
		const siblings = isInRoot ? this.roots : item.parent?.children;
		logger.debug(`remove(item=${item}): isInRoot → ${isInRoot}`);
		if (siblings) {
			del(siblings, item);
			this._onDidChange.fire(this);
		}
	}
}

class CallItemDataProvider implements vscode.TreeDataProvider<CallItem> {

	private readonly _emitter = new vscode.EventEmitter<CallItem | undefined>();
	readonly onDidChangeTreeData = this._emitter.event;

	private readonly _modelListener: vscode.Disposable;

	constructor(private _model: CallsModel) {
		logger.debug(`>>> Entering constructor(CallsModel=${CallsModel})`);
		this._modelListener = _model.onDidChange(e => this._emitter.fire(e instanceof CallItem ? e : undefined));
		logger.debug(`<<< Exiting constructor(CallsModel=${CallsModel})`);
	}

	dispose(): void {
		this._emitter.dispose();
		this._modelListener.dispose();
	}

	getTreeItem(element: CallItem): vscode.TreeItem {

		const item = new vscode.TreeItem(element.item.name);
		logger.debug(`getTreeItem(element=${element}): item → ${item}`);
		item.description = element.item.detail;
		item.tooltip = item.label && element.item.detail ? `${item.label} - ${element.item.detail}` : item.label ? `${item.label}` : element.item.detail;
		logger.debug(`getTreeItem(element=${element}): item.description → ${item.description}`);
		logger.debug(`getTreeItem(element=${element}): item.tooltip → ${item.tooltip}`);
		item.contextValue = 'call-item';
		logger.debug(`getTreeItem(element=${element}): item.contextValue → ${item.contextValue}`);
		item.iconPath = getThemeIcon(element.item.kind);

		type OpenArgs = [vscode.Uri, vscode.TextDocumentShowOptions];
		let openArgs: OpenArgs;

		if (element.model.direction === CallsDirection.Outgoing) {
		logger.debug(`>>> Entering getTreeItem(element=${element})`);

			openArgs = [element.item.uri, { selection: element.item.selectionRange.with({ end: element.item.selectionRange.start }) }];

		} else {
			// incoming call -> reveal first call instead of caller
			let firstLoctionStart: vscode.Position | undefined;
			if (element.locations) {
				for (const loc of element.locations) {
					if (loc.uri.toString() === element.item.uri.toString()) {
						firstLoctionStart = firstLoctionStart?.isBefore(loc.range.start) ? firstLoctionStart : loc.range.start;
					}
				}
			}
			if (!firstLoctionStart) {
				firstLoctionStart = element.item.selectionRange.start;
			}
			openArgs = [element.item.uri, { selection: new vscode.Range(firstLoctionStart, firstLoctionStart) }];
		}

		item.command = {
			command: 'vscode.open',
			title: vscode.l10n.t('Open Call'),
			arguments: openArgs
		};
		item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
		logger.debug(`<<< Exiting getTreeItem(element=${element})`);
		return item;
	}

	getChildren(element?: CallItem | undefined) {
		logger.debug(`>>> Entering getChildren(element=${element})`);
		logger.debug(`<<< Exiting getChildren(element=${element})`);
		return element
			? this._model.getCallChildren(element)
			: this._model.roots;
	}

	getParent(element: CallItem) {
		logger.debug(`>>> Entering getParent(element=${element})`);
		logger.debug(`<<< Exiting getParent(element=${element})`);
		return element.parent;
	}
}
