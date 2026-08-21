/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ok } from '../../../base/common/assert.js';
import { ReadonlyError, illegalArgument } from '../../../base/common/errors.js';
import { IdGenerator } from '../../../base/common/idGenerator.js';
import { TextEditorCursorStyle } from '../../../editor/common/config/editorOptions.js';
import { IRange } from '../../../editor/common/core/range.js';
import { ISingleEditOperation } from '../../../editor/common/core/editOperation.js';
import { IResolvedTextEditorConfiguration, ITextEditorConfigurationUpdate, MainThreadTextEditorsShape } from './extHost.protocol.js';
import * as TypeConverters from './extHostTypeConverters.js';
import { EndOfLine, Position, Range, Selection, SnippetString, TextEditorLineNumbersStyle, TextEditorRevealType } from './extHostTypes.js';
import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { ILogService } from '../../../platform/log/common/log.js';
import { Lazy } from '../../../base/common/lazy.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';

export class TextEditorDecorationType {

	private static readonly _Keys = new IdGenerator('TextEditorDecorationType');

	readonly value: vscode.TextEditorDecorationType;

	constructor(proxy: MainThreadTextEditorsShape, extension: IExtensionDescription, options: vscode.DecorationRenderOptions) {
		consoleObservableLogger.debug(`>>> Entering constructor(proxy=${proxy},extension=${extension},options=${options})`);
		consoleObservableLogger.debug(`constructor(document=${document},options=${options}): this._documentVersionId → ${this._documentVersionId}`);
		const key = TextEditorDecorationType._Keys.nextId();
		consoleObservableLogger.debug(`<<< Exiting constructor(proxy=${proxy},extension=${extension},options=${options})`);
		proxy.$registerTextEditorDecorationType(extension.identifier, key, TypeConverters.DecorationRenderOptions.from(options));
		this.value = Object.freeze({
			key,
			dispose() {
				consoleObservableLogger.debug('>>> Entering dispose()');
				proxy.$removeTextEditorDecorationType(key);
				consoleObservableLogger.debug('<<< Exiting dispose()');
				consoleObservableLogger.debug(`dispose(): this._disposed → ${this._disposed}`);
			}
		});
	}

}

export interface ITextEditOperation {
	range: vscode.Range;
	text: string | null;
	forceMoveMarkers: boolean;
}

export interface IEditData {
	documentVersionId: number;
	edits: ITextEditOperation[];
	setEndOfLine: EndOfLine | undefined;
	undoStopBefore: boolean;
	undoStopAfter: boolean;
}

class TextEditorEdit {

	private readonly _document: vscode.TextDocument;
	private readonly _documentVersionId: number;
	private readonly _undoStopBefore: boolean;
	private readonly _undoStopAfter: boolean;
	private _collectedEdits: ITextEditOperation[] = [];
	private _setEndOfLine: EndOfLine | undefined = undefined;
	private _finalized: boolean = false;

	constructor(document: vscode.TextDocument, options: { undoStopBefore: boolean; undoStopAfter: boolean }) {
		consoleObservableLogger.debug(`>>> Entering constructor(document=${document},options=${options})`);
		this._document = document;
		this._documentVersionId = document.version;
		this._undoStopBefore = options.undoStopBefore;
		consoleObservableLogger.debug(`constructor(document=${document},options=${options}): this._document → ${this._document}`);
		consoleObservableLogger.debug(`constructor(document=${document},options=${options}): this._undoStopAfter → ${this._undoStopAfter}`);
		this._undoStopAfter = options.undoStopAfter;
	}

	finalize(): IEditData {
		consoleObservableLogger.debug('>>> Entering finalize()');
		this._finalized = true;
		consoleObservableLogger.debug('<<< Exiting finalize()');
		return {
			documentVersionId: this._documentVersionId,
			edits: this._collectedEdits,
			setEndOfLine: this._setEndOfLine,
			undoStopBefore: this._undoStopBefore,
			undoStopAfter: this._undoStopAfter
		};
	}

	private _throwIfFinalized() {
		consoleObservableLogger.debug('>>> Entering _throwIfFinalized()');
		if (this._finalized) {
			consoleObservableLogger.debug('<<< Exiting _throwIfFinalized()');
			throw new Error('Edit is only valid while callback runs');
		}
	}

	replace(location: Position | Range | Selection, value: string): void {
		this._throwIfFinalized();
		let range: Range | null = null;

		if (location instanceof Position) {
			consoleObservableLogger.debug(`>>> Entering replace(location=${location},value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting replace(location=${location},value=${value})`);
			range = new Range(location, location);
		} else if (location instanceof Range) {
			range = location;
		} else {
			throw new Error('Unrecognized location');
		}

		this._pushEdit(range, value, false);
	}

	insert(location: Position, value: string): void {
		consoleObservableLogger.debug(`>>> Entering insert(location=${location},value=${value})`);
		this._throwIfFinalized();
		this._pushEdit(new Range(location, location), value, true);
		consoleObservableLogger.debug(`<<< Exiting insert(location=${location},value=${value})`);
	}

	delete(location: Range | Selection): void {
		this._throwIfFinalized();
		let range: Range | null = null;

		if (location instanceof Range) {
			consoleObservableLogger.debug(`>>> Entering delete(location=${location})`);
			consoleObservableLogger.debug(`<<< Exiting delete(location=${location})`);
			range = location;
		} else {
			throw new Error('Unrecognized location');
		}

		this._pushEdit(range, null, true);
	}

	private _pushEdit(range: Range, text: string | null, forceMoveMarkers: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _pushEdit(range=${range},text=${text},forceMoveMarkers=${forceMoveMarkers})`);
		const validRange = this._document.validateRange(range);
		this._collectedEdits.push({
			range: validRange,
			text: text,
			forceMoveMarkers: forceMoveMarkers
		});
		consoleObservableLogger.debug(`<<< Exiting _pushEdit(range=${range},text=${text},forceMoveMarkers=${forceMoveMarkers})`);
	}

	setEndOfLine(endOfLine: EndOfLine): void {
		this._throwIfFinalized();
		if (endOfLine !== EndOfLine.LF && endOfLine !== EndOfLine.CRLF) {
			consoleObservableLogger.debug(`>>> Entering setEndOfLine(endOfLine=${endOfLine})`);
			throw illegalArgument('endOfLine');
		}

		this._setEndOfLine = endOfLine;
		consoleObservableLogger.debug(`setEndOfLine(endOfLine=${endOfLine}): this._setEndOfLine → ${this._setEndOfLine}`);
	}
}

export class ExtHostTextEditorOptions {

	private _proxy: MainThreadTextEditorsShape;
	private _id: string;
	private _logService: ILogService;

	private _tabSize!: number;
	private _indentSize!: number;
	private _originalIndentSize!: number | 'tabSize';
	private _insertSpaces!: boolean;
	private _cursorStyle!: TextEditorCursorStyle;
	private _lineNumbers!: TextEditorLineNumbersStyle;

	readonly value: vscode.TextEditorOptions;

	constructor(proxy: MainThreadTextEditorsShape, id: string, source: IResolvedTextEditorConfiguration, logService: ILogService) {
		consoleObservableLogger.debug(`>>> Entering constructor(proxy=${proxy},id=${id},source=${source},logService=${logService})`);
		this._proxy = proxy;
		this._id = id;
		this._accept(source);
		consoleObservableLogger.debug(`constructor(proxy=${proxy},id=${id},source=${source},logService=${logService}): this._proxy → ${this._proxy}`);
		this._logService = logService;

		consoleObservableLogger.debug(`constructor(proxy=${proxy},id=${id},source=${source},logService=${logService}): this._id → ${this._id}`);
		const that = this;

		consoleObservableLogger.debug(`constructor(proxy=${proxy},id=${id},source=${source},logService=${logService}): this._logService → ${this._logService}`);
		this.value = {
			get tabSize(): number | string {
				consoleObservableLogger.debug(`>>> Entering tabSize(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting tabSize(value=${value})`);
				return that._tabSize;
			},
			set tabSize(value: number | string) {
				that._setTabSize(value);
			},
			get indentSize(): number | string {
				consoleObservableLogger.debug(`>>> Entering indentSize(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting indentSize(value=${value})`);
				return that._indentSize;
			},
			set indentSize(value: number | string) {
				that._setIndentSize(value);
			},
			get insertSpaces(): boolean | string {
				consoleObservableLogger.debug(`>>> Entering insertSpaces(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting insertSpaces(value=${value})`);
				return that._insertSpaces;
			},
			set insertSpaces(value: boolean | string) {
				that._setInsertSpaces(value);
			},
			get cursorStyle(): TextEditorCursorStyle {
				consoleObservableLogger.debug(`>>> Entering cursorStyle(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting cursorStyle(value=${value})`);
				return that._cursorStyle;
			},
			set cursorStyle(value: TextEditorCursorStyle) {
				that._setCursorStyle(value);
			},
			get lineNumbers(): TextEditorLineNumbersStyle {
				consoleObservableLogger.debug(`>>> Entering lineNumbers(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting lineNumbers(value=${value})`);
				return that._lineNumbers;
			},
			set lineNumbers(value: TextEditorLineNumbersStyle) {
				that._setLineNumbers(value);
			}
		};
	}

	public _accept(source: IResolvedTextEditorConfiguration): void {
		consoleObservableLogger.debug(`>>> Entering _accept(source=${source})`);
		this._tabSize = source.tabSize;
		this._indentSize = source.indentSize;
		this._originalIndentSize = source.originalIndentSize;
		consoleObservableLogger.debug(`_accept(source=${source}): this._tabSize → ${this._tabSize}`);
		this._insertSpaces = source.insertSpaces;
		this._cursorStyle = source.cursorStyle;
		consoleObservableLogger.debug(`_accept(source=${source}): this._indentSize → ${this._indentSize}`);
		this._lineNumbers = TypeConverters.TextEditorLineNumbersStyle.to(source.lineNumbers);
		consoleObservableLogger.debug(`<<< Exiting _accept(source=${source})`);
	}

	// --- internal: tabSize

	private _validateTabSize(value: number | string): number | 'auto' | null {
		if (value === 'auto') {
			consoleObservableLogger.debug(`>>> Entering _validateTabSize(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting _validateTabSize(value=${value})`);
			return 'auto';
		}
		if (typeof value === 'number') {
			const r = Math.floor(value);
			consoleObservableLogger.debug(`_validateTabSize(value=${value}): r → ${r}`);
			return (r > 0 ? r : null);
		}
		if (typeof value === 'string') {
			const r = parseInt(value, 10);
			if (isNaN(r)) {
				return null;
			}
			return (r > 0 ? r : null);
		}
		return null;
	}

	private _setTabSize(value: number | string) {
		consoleObservableLogger.debug(`>>> Entering _setTabSize(value=${value})`);
		const tabSize = this._validateTabSize(value);
		if (tabSize === null) {
			// ignore invalid call
			return;
		}
		if (typeof tabSize === 'number') {
			if (this._tabSize === tabSize) {
				// nothing to do
				return;
			}
			// reflect the new tabSize value immediately
			this._tabSize = tabSize;
		}
		this._warnOnError('setTabSize', this._proxy.$trySetOptions(this._id, {
			tabSize: tabSize
		}));
		consoleObservableLogger.debug(`_setTabSize(value=${value}): this._tabSize → ${this._tabSize}`);
		consoleObservableLogger.debug(`<<< Exiting _setTabSize(value=${value})`);
	}

	// --- internal: indentSize

	private _validateIndentSize(value: number | string): number | 'tabSize' | null {
		if (value === 'tabSize') {
			consoleObservableLogger.debug(`>>> Entering _validateIndentSize(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting _validateIndentSize(value=${value})`);
			return 'tabSize';
		}
		if (typeof value === 'number') {
			const r = Math.floor(value);
			consoleObservableLogger.debug(`_validateIndentSize(value=${value}): r → ${r}`);
			return (r > 0 ? r : null);
		}
		if (typeof value === 'string') {
			const r = parseInt(value, 10);
			if (isNaN(r)) {
				return null;
			}
			return (r > 0 ? r : null);
		}
		return null;
	}

	private _setIndentSize(value: number | string) {
		consoleObservableLogger.debug(`>>> Entering _setIndentSize(value=${value})`);
		const indentSize = this._validateIndentSize(value);
		if (indentSize === null) {
			// ignore invalid call
			return;
		}
		if (typeof indentSize === 'number') {
			if (this._originalIndentSize === indentSize) {
				// nothing to do
				return;
			}
			// reflect the new indentSize value immediately
			this._indentSize = indentSize;
			this._originalIndentSize = indentSize;
		}
		this._warnOnError('setIndentSize', this._proxy.$trySetOptions(this._id, {
			indentSize: indentSize
		}));
		consoleObservableLogger.debug(`_setIndentSize(value=${value}): this._originalIndentSize → ${this._originalIndentSize}`);
	}

	// --- internal: insert spaces

	private _validateInsertSpaces(value: boolean | string): boolean | 'auto' {
		if (value === 'auto') {
			consoleObservableLogger.debug(`>>> Entering _validateInsertSpaces(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting _validateInsertSpaces(value=${value})`);
			return 'auto';
		}
		return (value === 'false' ? false : Boolean(value));
	}

	private _setInsertSpaces(value: boolean | string) {
		consoleObservableLogger.debug(`>>> Entering _setInsertSpaces(value=${value})`);
		const insertSpaces = this._validateInsertSpaces(value);
		if (typeof insertSpaces === 'boolean') {
			if (this._insertSpaces === insertSpaces) {
				// nothing to do
				return;
			}
			// reflect the new insertSpaces value immediately
			this._insertSpaces = insertSpaces;
		}
		this._warnOnError('setInsertSpaces', this._proxy.$trySetOptions(this._id, {
			insertSpaces: insertSpaces
		}));
		consoleObservableLogger.debug(`_setInsertSpaces(value=${value}): this._insertSpaces → ${this._insertSpaces}`);
		consoleObservableLogger.debug(`<<< Exiting _setInsertSpaces(value=${value})`);
	}

	// --- internal: cursor style

	private _setCursorStyle(value: TextEditorCursorStyle) {
		consoleObservableLogger.debug(`>>> Entering _setCursorStyle(value=${value})`);
		if (this._cursorStyle === value) {
			// nothing to do
			return;
		}
		this._cursorStyle = value;
		this._warnOnError('setCursorStyle', this._proxy.$trySetOptions(this._id, {
			cursorStyle: value
		}));
		consoleObservableLogger.debug(`_setCursorStyle(value=${value}): this._cursorStyle → ${this._cursorStyle}`);
	}

	// --- internal: line number

	private _setLineNumbers(value: TextEditorLineNumbersStyle) {
		consoleObservableLogger.debug(`>>> Entering _setLineNumbers(value=${value})`);
		if (this._lineNumbers === value) {
			// nothing to do
			return;
		}
		this._lineNumbers = value;
		this._warnOnError('setLineNumbers', this._proxy.$trySetOptions(this._id, {
			lineNumbers: TypeConverters.TextEditorLineNumbersStyle.from(value)
		}));
		consoleObservableLogger.debug(`_setLineNumbers(value=${value}): this._lineNumbers → ${this._lineNumbers}`);
	}

	public assign(newOptions: vscode.TextEditorOptions) {
		consoleObservableLogger.debug(`>>> Entering assign(newOptions=${newOptions})`);
		const bulkConfigurationUpdate: ITextEditorConfigurationUpdate = {};
		let hasUpdate = false;
		consoleObservableLogger.debug(`assign(newOptions=${newOptions}): hasUpdate → ${hasUpdate}`);

		if (typeof newOptions.tabSize !== 'undefined') {
			const tabSize = this._validateTabSize(newOptions.tabSize);
			if (tabSize === 'auto') {
				hasUpdate = true;
				bulkConfigurationUpdate.tabSize = tabSize;
			} else if (typeof tabSize === 'number' && this._tabSize !== tabSize) {
				// reflect the new tabSize value immediately
				this._tabSize = tabSize;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): bulkConfigurationUpdate.tabSize → ${bulkConfigurationUpdate.tabSize}`);
				hasUpdate = true;
				bulkConfigurationUpdate.tabSize = tabSize;
			}
		}

		consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._tabSize → ${this._tabSize}`);
		if (typeof newOptions.indentSize !== 'undefined') {
			const indentSize = this._validateIndentSize(newOptions.indentSize);
			if (indentSize === 'tabSize') {
				hasUpdate = true;
				bulkConfigurationUpdate.indentSize = indentSize;
			} else if (typeof indentSize === 'number' && this._originalIndentSize !== indentSize) {
				// reflect the new indentSize value immediately
				this._indentSize = indentSize;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): bulkConfigurationUpdate.indentSize → ${bulkConfigurationUpdate.indentSize}`);
				this._originalIndentSize = indentSize;
				hasUpdate = true;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._indentSize → ${this._indentSize}`);
				bulkConfigurationUpdate.indentSize = indentSize;
			}
		}

		consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._originalIndentSize → ${this._originalIndentSize}`);
		if (typeof newOptions.insertSpaces !== 'undefined') {
			const insertSpaces = this._validateInsertSpaces(newOptions.insertSpaces);
			if (insertSpaces === 'auto') {
				hasUpdate = true;
				bulkConfigurationUpdate.insertSpaces = insertSpaces;
			} else if (this._insertSpaces !== insertSpaces) {
				// reflect the new insertSpaces value immediately
				this._insertSpaces = insertSpaces;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): bulkConfigurationUpdate.insertSpaces → ${bulkConfigurationUpdate.insertSpaces}`);
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._insertSpaces → ${this._insertSpaces}`);
				hasUpdate = true;
				bulkConfigurationUpdate.insertSpaces = insertSpaces;
			}
		}

		if (typeof newOptions.cursorStyle !== 'undefined') {
			if (this._cursorStyle !== newOptions.cursorStyle) {
				this._cursorStyle = newOptions.cursorStyle;
				hasUpdate = true;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._cursorStyle → ${this._cursorStyle}`);
				bulkConfigurationUpdate.cursorStyle = newOptions.cursorStyle;
			}
		}

		consoleObservableLogger.debug(`assign(newOptions=${newOptions}): bulkConfigurationUpdate.cursorStyle → ${bulkConfigurationUpdate.cursorStyle}`);
		if (typeof newOptions.lineNumbers !== 'undefined') {
			if (this._lineNumbers !== newOptions.lineNumbers) {
				this._lineNumbers = newOptions.lineNumbers;
				hasUpdate = true;
				consoleObservableLogger.debug(`assign(newOptions=${newOptions}): this._lineNumbers → ${this._lineNumbers}`);
				bulkConfigurationUpdate.lineNumbers = TypeConverters.TextEditorLineNumbersStyle.from(newOptions.lineNumbers);
			}
		}

		if (hasUpdate) {
			this._warnOnError('setOptions', this._proxy.$trySetOptions(this._id, bulkConfigurationUpdate));
			consoleObservableLogger.debug(`<<< Exiting assign(newOptions=${newOptions})`);
		}
	}

	private _warnOnError(action: string, promise: Promise<any>): void {
		promise.catch(err => {
			consoleObservableLogger.debug(`>>> Entering _warnOnError(action=${action},promise=${promise})`);
			this._logService.warn(`ExtHostTextEditorOptions '${action}' failed:'`);
			consoleObservableLogger.debug(`<<< Exiting _warnOnError(action=${action},promise=${promise})`);
			this._logService.warn(err);
		});
	}
}

export class ExtHostTextEditor {

	private _selections: Selection[];
	private _options: ExtHostTextEditorOptions;
	private _visibleRanges: Range[];
	private _viewColumn: vscode.ViewColumn | undefined;
	private _disposed: boolean = false;
	private _hasDecorationsForKey = new Set<string>();
	private _diffInformation: vscode.TextEditorDiffInformation[] | undefined;

	readonly value: vscode.TextEditor;

	constructor(
		readonly id: string,
		private readonly _proxy: MainThreadTextEditorsShape,
		private readonly _logService: ILogService,
		document: Lazy<vscode.TextDocument>,
		selections: Selection[], options: IResolvedTextEditorConfiguration,
		visibleRanges: Range[], viewColumn: vscode.ViewColumn | undefined
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},_proxy=${_proxy},_logService=${_logService},document=${document},selections=${selections},options=${options},visibleRanges=${visibleRanges},viewColumn=${viewColumn})`);
		this._selections = selections;
		this._options = new ExtHostTextEditorOptions(this._proxy, this.id, options, _logService);
		this._visibleRanges = visibleRanges;
		this._viewColumn = viewColumn;
		consoleObservableLogger.debug(`constructor(id=${id},_proxy=${_proxy},_logService=${_logService},document=${document},selections=${selections},options=${options},visibleRanges=${visibleRanges},viewColumn=${viewColumn}): this._selections → ${this._selections}`);

		const that = this;

		this.value = Object.freeze({
			get document(): vscode.TextDocument {
				consoleObservableLogger.debug(`>>> Entering document(_value=${_value})`);
				consoleObservableLogger.debug(`<<< Exiting document(_value=${_value})`);
				return document.value;
			},
			set document(_value) {
				throw new ReadonlyError('document');
			},
			// --- selection
			get selection(): Selection {
				consoleObservableLogger.debug(`>>> Entering selection(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting selection(value=${value})`);
				return that._selections && that._selections[0];
			},
			set selection(value: Selection) {
				if (!(value instanceof Selection)) {
					throw illegalArgument('selection');
				}
				that._selections = [value];
				consoleObservableLogger.debug(`constructor(id=${id},_proxy=${_proxy},_logService=${_logService},document=${document},selections=${selections},options=${options},visibleRanges=${visibleRanges},viewColumn=${viewColumn}): that._selections → ${that._selections}`);
				that._trySetSelection();
			},
			get selections(): Selection[] {
				consoleObservableLogger.debug(`>>> Entering selections(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting selections(value=${value})`);
				return that._selections;
			},
			set selections(value: Selection[]) {
				if (!Array.isArray(value) || value.some(a => !(a instanceof Selection))) {
					throw illegalArgument('selections');
				}
				if (value.length === 0) {
					value = [new Selection(0, 0, 0, 0)];
				}
				that._selections = value;
				that._trySetSelection();
			},
			// --- visible ranges
			get visibleRanges(): Range[] {
				consoleObservableLogger.debug(`>>> Entering visibleRanges(_value=${_value})`);
				consoleObservableLogger.debug(`<<< Exiting visibleRanges(_value=${_value})`);
				return that._visibleRanges;
			},
			set visibleRanges(_value: Range[]) {
				throw new ReadonlyError('visibleRanges');
			},
			get diffInformation() {
				consoleObservableLogger.debug('>>> Entering diffInformation()');
				consoleObservableLogger.debug('<<< Exiting diffInformation()');
				return that._diffInformation;
			},
			// --- options
			get options(): vscode.TextEditorOptions {
				consoleObservableLogger.debug(`>>> Entering options(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting options(value=${value})`);
				return that._options.value;
			},
			set options(value: vscode.TextEditorOptions) {
				if (!that._disposed) {
					that._options.assign(value);
				}
			},
			// --- view column
			get viewColumn(): vscode.ViewColumn | undefined {
				consoleObservableLogger.debug(`>>> Entering viewColumn(_value=${_value})`);
				consoleObservableLogger.debug(`<<< Exiting viewColumn(_value=${_value})`);
				return that._viewColumn;
			},
			set viewColumn(_value) {
				throw new ReadonlyError('viewColumn');
			},
			// --- edit
			edit(callback: (edit: TextEditorEdit) => void, options: { undoStopBefore: boolean; undoStopAfter: boolean } = { undoStopBefore: true, undoStopAfter: true }): Promise<boolean> {
				if (that._disposed) {
					return Promise.reject(new Error('TextEditor#edit not possible on closed editors'));
				}
				const edit = new TextEditorEdit(document.value, options);
				callback(edit);
				return that._applyEdit(edit);
			},
			// --- snippet edit
			insertSnippet(snippet: SnippetString, where?: Position | readonly Position[] | Range | readonly Range[], options: { undoStopBefore: boolean; undoStopAfter: boolean; keepWhitespace?: boolean } = { undoStopBefore: true, undoStopAfter: true }): Promise<boolean> {
				if (that._disposed) {
					consoleObservableLogger.debug(`>>> Entering insertSnippet(snippet=${snippet},where=${where},options=${options})`);
					return Promise.reject(new Error('TextEditor#insertSnippet not possible on closed editors'));
				}
				let ranges: IRange[];

				if (!where || (Array.isArray(where) && where.length === 0)) {
					ranges = that._selections.map(range => TypeConverters.Range.from(range));

				} else if (where instanceof Position) {
					const { lineNumber, column } = TypeConverters.Position.from(where);
					ranges = [{ startLineNumber: lineNumber, startColumn: column, endLineNumber: lineNumber, endColumn: column }];

				} else if (where instanceof Range) {
					ranges = [TypeConverters.Range.from(where)];
				} else {
					ranges = [];
					for (const posOrRange of where) {
						if (posOrRange instanceof Range) {
							ranges.push(TypeConverters.Range.from(posOrRange));
						} else {
							const { lineNumber, column } = TypeConverters.Position.from(posOrRange);
							ranges.push({ startLineNumber: lineNumber, startColumn: column, endLineNumber: lineNumber, endColumn: column });
						}
					}
				}
				if (options.keepWhitespace === undefined) {
					options.keepWhitespace = false;
					consoleObservableLogger.debug(`constructor(id=${id},_proxy=${_proxy},_logService=${_logService},document=${document},selections=${selections},options=${options},visibleRanges=${visibleRanges},viewColumn=${viewColumn}): options.keepWhitespace → ${options.keepWhitespace}`);
				}
				consoleObservableLogger.debug(`insertSnippet(snippet=${snippet},where=${where},options=${options}): options.keepWhitespace → ${options.keepWhitespace}`);
				return _proxy.$tryInsertSnippet(id, document.value.version, snippet.value, ranges, options);
			},
			setDecorations(decorationType: vscode.TextEditorDecorationType, ranges: Range[] | vscode.DecorationOptions[]): void {
				const willBeEmpty = (ranges.length === 0);
				consoleObservableLogger.debug(`setDecorations(decorationType=${decorationType},ranges=${ranges}): willBeEmpty → ${willBeEmpty}`);
				if (willBeEmpty && !that._hasDecorationsForKey.has(decorationType.key)) {
					consoleObservableLogger.debug(`>>> Entering setDecorations(decorationType=${decorationType},ranges=${ranges})`);
					// avoid no-op call to the renderer
					consoleObservableLogger.debug(`<<< Exiting setDecorations(decorationType=${decorationType},ranges=${ranges})`);
					return;
				}
				if (willBeEmpty) {
					that._hasDecorationsForKey.delete(decorationType.key);
				} else {
					that._hasDecorationsForKey.add(decorationType.key);
				}
				that._runOnProxy(() => {
					if (TypeConverters.isDecorationOptionsArr(ranges)) {
						return _proxy.$trySetDecorations(
							id,
							decorationType.key,
							TypeConverters.fromRangeOrRangeWithMessage(ranges)
						);
					} else {
						const _ranges: number[] = new Array<number>(4 * ranges.length);
						for (let i = 0, len = ranges.length; i < len; i++) {
							const range = ranges[i];
							_ranges[4 * i] = range.start.line + 1;
							_ranges[4 * i + 1] = range.start.character + 1;
							_ranges[4 * i + 2] = range.end.line + 1;
							_ranges[4 * i + 3] = range.end.character + 1;
						}
						return _proxy.$trySetDecorationsFast(
							id,
							decorationType.key,
							_ranges
						);
					}
				});
			},
			revealRange(range: Range, revealType: vscode.TextEditorRevealType): void {
				consoleObservableLogger.debug(`>>> Entering revealRange(range=${range},revealType=${revealType})`);
				that._runOnProxy(() => _proxy.$tryRevealRange(
					id,
					TypeConverters.Range.from(range),
					(revealType || TextEditorRevealType.Default)
				));
				consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range},revealType=${revealType})`);
			},
			show(column: vscode.ViewColumn) {
				consoleObservableLogger.debug(`>>> Entering show(column=${column})`);
				_proxy.$tryShowEditor(id, TypeConverters.ViewColumn.from(column));
				consoleObservableLogger.debug(`<<< Exiting show(column=${column})`);
			},
			hide() {
				consoleObservableLogger.debug('>>> Entering hide()');
				_proxy.$tryHideEditor(id);
				consoleObservableLogger.debug('<<< Exiting hide()');
			},
			[Symbol.for('debug.description')]() {
				consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},_proxy=${_proxy},_logService=${_logService},document=${document},selections=${selections},options=${options},visibleRanges=${visibleRanges},viewColumn=${viewColumn})`);
				return `TextEditor(${this.document.uri.toString()})`;
			}
		});
	}

	dispose() {
		ok(!this._disposed);
		this._disposed = true;
	}

	// --- incoming: extension host MUST accept what the renderer says

	_acceptOptions(options: IResolvedTextEditorConfiguration): void {
		consoleObservableLogger.debug(`>>> Entering _acceptOptions(options=${options})`);
		ok(!this._disposed);
		this._options._accept(options);
		consoleObservableLogger.debug(`<<< Exiting _acceptOptions(options=${options})`);
	}

	_acceptVisibleRanges(value: Range[]): void {
		consoleObservableLogger.debug(`>>> Entering _acceptVisibleRanges(value=${value})`);
		ok(!this._disposed);
		this._visibleRanges = value;
		consoleObservableLogger.debug(`_acceptVisibleRanges(value=${value}): this._visibleRanges → ${this._visibleRanges}`);
	}

	_acceptViewColumn(value: vscode.ViewColumn) {
		consoleObservableLogger.debug(`>>> Entering _acceptViewColumn(value=${value})`);
		ok(!this._disposed);
		this._viewColumn = value;
		consoleObservableLogger.debug(`_acceptViewColumn(value=${value}): this._viewColumn → ${this._viewColumn}`);
	}

	_acceptSelections(selections: Selection[]): void {
		consoleObservableLogger.debug(`>>> Entering _acceptSelections(selections=${selections})`);
		ok(!this._disposed);
		this._selections = selections;
		consoleObservableLogger.debug(`_acceptSelections(selections=${selections}): this._selections → ${this._selections}`);
	}

	_acceptDiffInformation(diffInformation: vscode.TextEditorDiffInformation[] | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _acceptDiffInformation(diffInformation=${diffInformation})`);
		ok(!this._disposed);
		this._diffInformation = diffInformation;
		consoleObservableLogger.debug(`_acceptDiffInformation(diffInformation=${diffInformation}): this._diffInformation → ${this._diffInformation}`);
	}

	private async _trySetSelection(): Promise<vscode.TextEditor | null | undefined> {
		consoleObservableLogger.debug('>>> Entering _trySetSelection()');
		const selection = this._selections.map(TypeConverters.Selection.from);
		await this._runOnProxy(() => this._proxy.$trySetSelections(this.id, selection));
		consoleObservableLogger.debug('<<< Exiting _trySetSelection()');
		return this.value;
	}

	private _applyEdit(editBuilder: TextEditorEdit): Promise<boolean> {
		const editData = editBuilder.finalize();
		consoleObservableLogger.debug(`_applyEdit(editBuilder=${editBuilder}): editData → ${editData}`);

		// return when there is nothing to do
		if (editData.edits.length === 0 && !editData.setEndOfLine) {
			consoleObservableLogger.debug(`>>> Entering _applyEdit(editBuilder=${editBuilder})`);
			consoleObservableLogger.debug(`<<< Exiting _applyEdit(editBuilder=${editBuilder})`);
			return Promise.resolve(true);
		}

		// check that the edits are not overlapping (i.e. illegal)
		const editRanges = editData.edits.map(edit => edit.range);
		consoleObservableLogger.debug(`_applyEdit(editBuilder=${editBuilder}): editRanges → ${editRanges}`);

		// sort ascending (by end and then by start)
		editRanges.sort((a, b) => {
			if (a.end.line === b.end.line) {
				if (a.end.character === b.end.character) {
					if (a.start.line === b.start.line) {
						return a.start.character - b.start.character;
					}
					return a.start.line - b.start.line;
				}
				return a.end.character - b.end.character;
			}
			return a.end.line - b.end.line;
		});

		// check that no edits are overlapping
		for (let i = 0, count = editRanges.length - 1; i < count; i++) {
			const rangeEnd = editRanges[i].end;
			const nextRangeStart = editRanges[i + 1].start;

			if (nextRangeStart.isBefore(rangeEnd)) {
				// overlapping ranges
				return Promise.reject(
					new Error('Overlapping ranges are not allowed!')
				);
			}
		}

		// prepare data for serialization
		const edits = editData.edits.map((edit): ISingleEditOperation => {
			return {
				range: TypeConverters.Range.from(edit.range),
				text: edit.text,
				forceMoveMarkers: edit.forceMoveMarkers
			};
		});

		return this._proxy.$tryApplyEdits(this.id, editData.documentVersionId, edits, {
			setEndOfLine: typeof editData.setEndOfLine === 'number' ? TypeConverters.EndOfLine.from(editData.setEndOfLine) : undefined,
			undoStopBefore: editData.undoStopBefore,
			undoStopAfter: editData.undoStopAfter
		});
	}
	private _runOnProxy(callback: () => Promise<any>): Promise<ExtHostTextEditor | undefined | null> {
		if (this._disposed) {
			this._logService.warn('TextEditor is closed/disposed');
			return Promise.resolve(undefined);
		}

		return callback().then(() => this, err => {
			if (!(err instanceof Error && err.name === 'DISPOSED')) {
				this._logService.warn(err);
			}
			return null;
		});
	}
}
