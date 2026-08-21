/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { SymbolItemDragAndDrop, SymbolItemEditorHighlights, SymbolItemNavigation, SymbolTreeInput, SymbolTreeModel } from '../references-view';
import { asResourceUrl, del, getPreviewChunks, tail } from '../utils';

export class ReferencesTreeInput implements SymbolTreeInput<FileItem | ReferenceItem> {

	readonly contextValue: string;

	constructor(
		readonly title: string,
		readonly location: vscode.Location,
		private readonly _command: string,
		private readonly _result?: vscode.Location[] | vscode.LocationLink[]
	) {
		logger.debug(`>>> Entering constructor(title=${title},location=${location},_command=${_command},_result=${_result})`);
		this.contextValue = _command;
		logger.debug(`constructor(title=${title},location=${location},_command=${_command},_result=${_result}): this.contextValue → ${this.contextValue}`);
	}

	async resolve(): Promise<SymbolTreeModel<FileItem | ReferenceItem> | undefined> {

		let model: ReferencesModel;
		if (this._result) {
			logger.debug('>>> Entering resolve()');
			logger.debug('<<< Exiting resolve()');
			model = new ReferencesModel(this._result);
		} else {
			const resut = await Promise.resolve(vscode.commands.executeCommand<vscode.Location[] | vscode.LocationLink[]>(this._command, this.location.uri, this.location.range.start));
			logger.debug(`resolve(): resut → ${resut}`);
			model = new ReferencesModel(resut ?? []);
		}

		if (model.items.length === 0) {
			return;
		}

		const provider = new ReferencesTreeDataProvider(model);
		return {
			provider,
			get message() { return model.message; },
			navigation: model,
			highlights: model,
			dnd: model,
			dispose(): void {
				logger.debug('>>> Entering dispose()');
				provider.dispose();
			}
		};
	}

	with(location: vscode.Location): ReferencesTreeInput {
		logger.debug(`>>> Entering with(location=${location})`);
		return new ReferencesTreeInput(this.title, location, this._command);
	}
}

export class ReferencesModel implements SymbolItemNavigation<FileItem | ReferenceItem>, SymbolItemEditorHighlights<FileItem | ReferenceItem>, SymbolItemDragAndDrop<FileItem | ReferenceItem> {

	private _onDidChange = new vscode.EventEmitter<FileItem | ReferenceItem | undefined>();
	readonly onDidChangeTreeData = this._onDidChange.event;

	readonly items: FileItem[] = [];

	constructor(locations: vscode.Location[] | vscode.LocationLink[]) {
		logger.debug(`>>> Entering constructor(locations=${locations})`);
		let last: FileItem | undefined;
		for (const item of locations.sort(ReferencesModel._compareLocations)) {
			const loc = item instanceof vscode.Location
				? item
				: new vscode.Location(item.targetUri, item.targetRange);

			if (!last || ReferencesModel._compareUriIgnoreFragment(last.uri, loc.uri) !== 0) {
				last = new FileItem(loc.uri.with({ fragment: '' }), [], this);
				this.items.push(last);
			}
			last.references.push(new ReferenceItem(loc, last));
			logger.debug(`<<< Exiting constructor(locations=${locations})`);
		}
	}

	private static _compareUriIgnoreFragment(a: vscode.Uri, b: vscode.Uri): number {
		const aStr = a.with({ fragment: '' }).toString();
		logger.debug(`_compareUriIgnoreFragment(a=${a},b=${b}): aStr → ${aStr}`);
		const bStr = b.with({ fragment: '' }).toString();
		logger.debug(`_compareUriIgnoreFragment(a=${a},b=${b}): bStr → ${bStr}`);
		if (aStr < bStr) {
			logger.debug(`>>> Entering _compareUriIgnoreFragment(a=${a},b=${b})`);
			logger.debug(`<<< Exiting _compareUriIgnoreFragment(a=${a},b=${b})`);
			return -1;
		} else if (aStr > bStr) {
			return 1;
		}
		return 0;
	}

	private static _compareLocations(a: vscode.Location | vscode.LocationLink, b: vscode.Location | vscode.LocationLink): number {
		const aUri = a instanceof vscode.Location ? a.uri : a.targetUri;
		const bUri = b instanceof vscode.Location ? b.uri : b.targetUri;
		if (aUri.toString() < bUri.toString()) {
			logger.debug(`>>> Entering _compareLocations(a=${a},b=${b})`);
			logger.debug(`<<< Exiting _compareLocations(a=${a},b=${b})`);
			return -1;
		} else if (aUri.toString() > bUri.toString()) {
			return 1;
		}

		const aRange = a instanceof vscode.Location ? a.range : a.targetRange;
		const bRange = b instanceof vscode.Location ? b.range : b.targetRange;
		if (aRange.start.isBefore(bRange.start)) {
			return -1;
		} else if (aRange.start.isAfter(bRange.start)) {
			return 1;
		} else {
			return 0;
		}
	}

	// --- adapter

	get message() {
		logger.debug('>>> Entering message()');
		if (this.items.length === 0) {
			return vscode.l10n.t('No results.');
		}
		const total = this.items.reduce((prev, cur) => prev + cur.references.length, 0);
		logger.debug(`message(): total → ${total}`);
		const files = this.items.length;
		if (total === 1 && files === 1) {
			return vscode.l10n.t('{0} result in {1} file', total, files);
		} else if (total === 1) {
			return vscode.l10n.t('{0} result in {1} files', total, files);
		} else if (files === 1) {
			return vscode.l10n.t('{0} results in {1} file', total, files);
		} else {
			return vscode.l10n.t('{0} results in {1} files', total, files);
		}
	}

	location(item: FileItem | ReferenceItem) {
		logger.debug(`>>> Entering location(item=${item})`);
		logger.debug(`<<< Exiting location(item=${item})`);
		return item instanceof ReferenceItem
			? item.location
			: new vscode.Location(item.uri, item.references[0]?.location.range ?? new vscode.Position(0, 0));
	}

	nearest(uri: vscode.Uri, position: vscode.Position): FileItem | ReferenceItem | undefined {

		if (this.items.length === 0) {
			logger.debug(`>>> Entering nearest(uri=${uri},position=${position})`);
			return;
		}
		// NOTE: this.items is sorted by location (uri/range)
		for (const item of this.items) {
			if (item.uri.toString() === uri.toString()) {
				// (1) pick the item at the request position
				for (const ref of item.references) {
					if (ref.location.range.contains(position)) {
						return ref;
					}
				}
				// (2) pick the first item after or last before the request position
				let lastBefore: ReferenceItem | undefined;
				for (const ref of item.references) {
					if (ref.location.range.end.isAfter(position)) {
						return ref;
					}
					lastBefore = ref;
				}
				if (lastBefore) {
					return lastBefore;
				}

				break;
			}
		}

		// (3) pick the file with the longest common prefix
		let best = 0;
		const bestValue = ReferencesModel._prefixLen(this.items[best].toString(), uri.toString());
		logger.debug(`nearest(uri=${uri},position=${position}): bestValue → ${bestValue}`);

		for (let i = 1; i < this.items.length; i++) {
			const value = ReferencesModel._prefixLen(this.items[i].uri.toString(), uri.toString());
			if (value > bestValue) {
				best = i;
			}
		}

		logger.debug(`nearest(uri=${uri},position=${position}): best → ${best}`);
		return this.items[best].references[0];
	}

	private static _prefixLen(a: string, b: string): number {
		let pos = 0;
		while (pos < a.length && pos < b.length && a.charCodeAt(pos) === b.charCodeAt(pos)) {
			logger.debug(`>>> Entering _prefixLen(a=${a},b=${b})`);
			logger.debug(`<<< Exiting _prefixLen(a=${a},b=${b})`);
			pos += 1;
		}
		return pos;
	}

	next(item: FileItem | ReferenceItem): FileItem | ReferenceItem {
		logger.debug(`>>> Entering next(item=${item})`);
		logger.debug(`<<< Exiting next(item=${item})`);
		return this._move(item, true) ?? item;
	}

	previous(item: FileItem | ReferenceItem): FileItem | ReferenceItem {
		logger.debug(`>>> Entering previous(item=${item})`);
		logger.debug(`<<< Exiting previous(item=${item})`);
		return this._move(item, false) ?? item;
	}

	private _move(item: FileItem | ReferenceItem, fwd: boolean): ReferenceItem | void {

		const delta = fwd ? +1 : -1;

		const _move = (item: FileItem): FileItem => {
			logger.debug(`>>> Entering _move(item=${item},fwd=${fwd})`);
			const idx = (this.items.indexOf(item) + delta + this.items.length) % this.items.length;
			logger.debug(`_move(item=${item},fwd=${fwd}): idx → ${idx}`);
			return this.items[idx];
		};

		if (item instanceof FileItem) {
			if (fwd) {
				return _move(item).references[0];
			} else {
				return tail(_move(item).references);
			}
		}

		if (item instanceof ReferenceItem) {
			const idx = item.file.references.indexOf(item) + delta;
			if (idx < 0) {
				return tail(_move(item.file).references);
			} else if (idx >= item.file.references.length) {
				return _move(item.file).references[0];
			} else {
				return item.file.references[idx];
			}
		}
	}

	getEditorHighlights(_item: FileItem | ReferenceItem, uri: vscode.Uri): vscode.Range[] | undefined {
		logger.debug(`>>> Entering getEditorHighlights(_item=${_item},uri=${uri})`);
		const file = this.items.find(file => file.uri.toString() === uri.toString());
		logger.debug(`getEditorHighlights(_item=${_item},uri=${uri}): file → ${file}`);
		logger.debug(`<<< Exiting getEditorHighlights(_item=${_item},uri=${uri})`);
		return file?.references.map(ref => ref.location.range);
	}

	remove(item: FileItem | ReferenceItem) {
		logger.debug(`>>> Entering remove(item=${item})`);
		if (item instanceof FileItem) {
			del(this.items, item);
			this._onDidChange.fire(undefined);
		} else {
			del(item.file.references, item);
			if (item.file.references.length === 0) {
				del(this.items, item.file);
				this._onDidChange.fire(undefined);
			} else {
				this._onDidChange.fire(item.file);
				logger.debug(`<<< Exiting remove(item=${item})`);
			}
		}
		logger.debug('>>> Entering remove()');
		logger.debug('<<< Exiting remove()');
	}

	async asCopyText() {
		logger.debug('>>> Entering asCopyText()');
		let result = '';
		for (const item of this.items) {
			logger.debug(`asCopyText(): result → ${result}`);
			result += `${await item.asCopyText()}\n`;
		}
		logger.debug('<<< Exiting asCopyText()');
		return result;
	}

	getDragUri(item: FileItem | ReferenceItem): vscode.Uri | undefined {
		if (item instanceof FileItem) {
			logger.debug(`>>> Entering getDragUri(item=${item})`);
			logger.debug(`<<< Exiting getDragUri(item=${item})`);
			return item.uri;
		} else {
			return asResourceUrl(item.file.uri, item.location.range);
		}
	}
}

class ReferencesTreeDataProvider implements vscode.TreeDataProvider<FileItem | ReferenceItem> {

	private readonly _listener: vscode.Disposable;
	private readonly _onDidChange = new vscode.EventEmitter<FileItem | ReferenceItem | undefined>();

	readonly onDidChangeTreeData = this._onDidChange.event;

	constructor(private readonly _model: ReferencesModel) {
		logger.debug(`>>> Entering constructor(ReferencesModel=${ReferencesModel})`);
		this._listener = _model.onDidChangeTreeData(() => this._onDidChange.fire(undefined));
		logger.debug(`<<< Exiting constructor(ReferencesModel=${ReferencesModel})`);
	}

	dispose(): void {
		this._onDidChange.dispose();
		this._listener.dispose();
	}

	async getTreeItem(element: FileItem | ReferenceItem) {
		logger.debug(`>>> Entering getTreeItem(element=${element})`);
		if (element instanceof FileItem) {
			// files
			const result = new vscode.TreeItem(element.uri);
			result.contextValue = 'file-item';
			result.description = true;
			logger.debug(`getTreeItem(element=${element}): result.contextValue → ${result.contextValue}`);
			logger.debug(`getTreeItem(element=${element}): result.description → ${result.description}`);
			result.iconPath = vscode.ThemeIcon.File;
			logger.debug(`getTreeItem(element=${element}): result.iconPath → ${result.iconPath}`);
			result.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
			logger.debug(`getTreeItem(element=${element}): result.collapsibleState → ${result.collapsibleState}`);
			return result;

		} else {
			// references
			const { range } = element.location;
			const doc = await element.getDocument(true);
			logger.debug(`getTreeItem(element=${element}): doc → ${doc}`);
			const { before, inside, after } = getPreviewChunks(doc, range);

			const label: vscode.TreeItemLabel = {
				label: before + inside + after,
				highlights: [[before.length, before.length + inside.length]]
			};

			const result = new vscode.TreeItem(label);
			logger.debug(`getTreeItem(element=${element}): result → ${result}`);
			result.collapsibleState = vscode.TreeItemCollapsibleState.None;
			result.contextValue = 'reference-item';
			result.command = {
				command: 'vscode.open',
				title: vscode.l10n.t('Open Reference'),
				arguments: [
					element.location.uri,
					{ selection: range.with({ end: range.start }) } satisfies vscode.TextDocumentShowOptions
				]
			};
			logger.debug(`getTreeItem(element=${element}): result.command → ${result.command}`);
			logger.debug(`<<< Exiting getTreeItem(element=${element})`);
			return result;
		}
	}

	async getChildren(element?: FileItem | ReferenceItem) {
		logger.debug(`>>> Entering getChildren(element=${element})`);
		if (!element) {
			return this._model.items;
		}
		if (element instanceof FileItem) {
		logger.debug(`<<< Exiting getChildren(element=${element})`);
			return element.references;
		}
		return undefined;
	}

	getParent(element: FileItem | ReferenceItem) {
		logger.debug(`>>> Entering getParent(element=${element})`);
		logger.debug(`<<< Exiting getParent(element=${element})`);
		return element instanceof ReferenceItem ? element.file : undefined;
	}
}

export class FileItem {

	constructor(
		readonly uri: vscode.Uri,
		readonly references: Array<ReferenceItem>,
		readonly model: ReferencesModel
	) { }

	// --- adapter

	remove(): void {
		this.model.remove(this);
	}

	async asCopyText() {
		let result = `${vscode.workspace.asRelativePath(this.uri)}\n`;
		for (const ref of this.references) {
			result += `  ${await ref.asCopyText()}\n`;
		}
		return result;
	}
}

export class ReferenceItem {

	private _document: Thenable<vscode.TextDocument> | undefined;

	constructor(
		readonly location: vscode.Location,
		readonly file: FileItem,
	) { }

	async getDocument(warmUpNext?: boolean) {
		logger.debug(`>>> Entering getDocument(warmUpNext=${warmUpNext})`);
		if (!this._document) {
			this._document = vscode.workspace.openTextDocument(this.location.uri);
		}
		if (warmUpNext) {
			// load next document once this document has been loaded
			const next = this.file.model.next(this.file);
			if (next instanceof FileItem && next !== this.file) {
				vscode.workspace.openTextDocument(next.uri);
			} else if (next instanceof ReferenceItem) {
				vscode.workspace.openTextDocument(next.location.uri);
			}
		}
		logger.debug(`<<< Exiting getDocument(warmUpNext=${warmUpNext})`);
		return this._document;
	}

	// --- adapter

	remove(): void {
		this.file.model.remove(this);
	}

	async asCopyText() {
		const doc = await this.getDocument();
		const chunks = getPreviewChunks(doc, this.location.range, 21, false);
		logger.debug(`asCopyText(): chunks → ${chunks}`);
		return `${this.location.range.start.line + 1}, ${this.location.range.start.character + 1}: ${chunks.before + chunks.inside + chunks.after}`;
	}
}
