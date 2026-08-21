consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ConfigurationChangedEvent, EditorAutoClosingEditStrategy, EditorAutoClosingStrategy, EditorAutoIndentStrategy, EditorAutoSurroundStrategy, EditorOption } from './config/editorOptions.js';
import { LineTokens } from './tokens/lineTokens.js';
import { Position } from './core/position.js';
import { Range } from './core/range.js';
import { ISelection, Selection } from './core/selection.js';
import { ICommand } from './editorCommon.js';
import { IEditorConfiguration } from './config/editorConfiguration.js';
import { PositionAffinity, TextModelResolvedOptions } from './model.js';
import { AutoClosingPairs } from './languages/languageConfiguration.js';
import { ILanguageConfigurationService } from './languages/languageConfigurationRegistry.js';
import { createScopedLineTokens } from './languages/supports.js';
import { IElectricAction } from './languages/supports/electricCharacter.js';
import { CursorColumns } from './core/cursorColumns.js';
import { normalizeIndentation } from './core/misc/indentation.js';
import { InputMode } from './inputMode.js';

export interface IColumnSelectData {
	isReal: boolean;
	fromViewLineNumber: number;
	fromViewVisualColumn: number;
	toViewLineNumber: number;
	toViewVisualColumn: number;
}

/**
 * This is an operation type that will be recorded for undo/redo purposes.
 * The goal is to introduce an undo stop when the controller switches between different operation types.
 */
export const enum EditOperationType {
	Other = 0,
	DeletingLeft = 2,
	DeletingRight = 3,
	TypingOther = 4,
	TypingFirstSpace = 5,
	TypingConsecutiveSpace = 6,
}

export interface CharacterMap {
	[char: string]: string;
}

const autoCloseAlways = () => true;
const autoCloseNever = () => false;
const autoCloseBeforeWhitespace = (chr: string) => (chr === ' ' || chr === '\t');

export class CursorConfiguration {
	_cursorMoveConfigurationBrand: void = undefined;

	public readonly readOnly: boolean;
	public readonly tabSize: number;
	public readonly indentSize: number;
	public readonly insertSpaces: boolean;
	public readonly stickyTabStops: boolean;
	public readonly pageSize: number;
	public readonly lineHeight: number;
	public readonly typicalHalfwidthCharacterWidth: number;
	public readonly useTabStops: boolean;
	public readonly trimWhitespaceOnDelete: boolean;
	public readonly wordSeparators: string;
	public readonly emptySelectionClipboard: boolean;
	public readonly copyWithSyntaxHighlighting: boolean;
	public readonly multiCursorMergeOverlapping: boolean;
	public readonly multiCursorPaste: 'spread' | 'full';
	public readonly multiCursorLimit: number;
	public readonly autoClosingBrackets: EditorAutoClosingStrategy;
	public readonly autoClosingComments: EditorAutoClosingStrategy;
	public readonly autoClosingQuotes: EditorAutoClosingStrategy;
	public readonly autoClosingDelete: EditorAutoClosingEditStrategy;
	public readonly autoClosingOvertype: EditorAutoClosingEditStrategy;
	public readonly autoSurround: EditorAutoSurroundStrategy;
	public readonly autoIndent: EditorAutoIndentStrategy;
	public readonly autoClosingPairs: AutoClosingPairs;
	public readonly surroundingPairs: CharacterMap;
	public readonly blockCommentStartToken: string | null;
	public readonly shouldAutoCloseBefore: { quote: (ch: string) => boolean; bracket: (ch: string) => boolean; comment: (ch: string) => boolean };
	public readonly wordSegmenterLocales: string[];
	public readonly overtypeOnPaste: boolean;

	private readonly _languageId: string;
	private _electricChars: { [key: string]: boolean } | null;

	public static shouldRecreate(e: ConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering shouldRecreate(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting shouldRecreate(e=${e})`);
		return (
			e.hasChanged(EditorOption.layoutInfo)
			|| e.hasChanged(EditorOption.wordSeparators)
			|| e.hasChanged(EditorOption.emptySelectionClipboard)
			|| e.hasChanged(EditorOption.multiCursorMergeOverlapping)
			|| e.hasChanged(EditorOption.multiCursorPaste)
			|| e.hasChanged(EditorOption.multiCursorLimit)
			|| e.hasChanged(EditorOption.autoClosingBrackets)
			|| e.hasChanged(EditorOption.autoClosingComments)
			|| e.hasChanged(EditorOption.autoClosingQuotes)
			|| e.hasChanged(EditorOption.autoClosingDelete)
			|| e.hasChanged(EditorOption.autoClosingOvertype)
			|| e.hasChanged(EditorOption.autoSurround)
			|| e.hasChanged(EditorOption.useTabStops)
			|| e.hasChanged(EditorOption.trimWhitespaceOnDelete)
			|| e.hasChanged(EditorOption.fontInfo)
			|| e.hasChanged(EditorOption.readOnly)
			|| e.hasChanged(EditorOption.wordSegmenterLocales)
			|| e.hasChanged(EditorOption.overtypeOnPaste)
		);
	}

	constructor(
		languageId: string,
		modelOptions: TextModelResolvedOptions,
		configuration: IEditorConfiguration,
		public readonly languageConfigurationService: ILanguageConfigurationService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService})`);
		this._languageId = languageId;

		const options = configuration.options;
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this._languageId → ${this._languageId}`);
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): layoutInfo → ${layoutInfo}`);
		const fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): fontInfo → ${fontInfo}`);

		this.readOnly = options.get(EditorOption.readOnly);
		this.tabSize = modelOptions.tabSize;
		this.indentSize = modelOptions.indentSize;
		this.insertSpaces = modelOptions.insertSpaces;
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.tabSize → ${this.tabSize}`);
		this.stickyTabStops = options.get(EditorOption.stickyTabStops);
		this.lineHeight = fontInfo.lineHeight;
		this.typicalHalfwidthCharacterWidth = fontInfo.typicalHalfwidthCharacterWidth;
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.indentSize → ${this.indentSize}`);
		this.pageSize = Math.max(1, Math.floor(layoutInfo.height / this.lineHeight) - 2);
		this.useTabStops = options.get(EditorOption.useTabStops);
		this.trimWhitespaceOnDelete = options.get(EditorOption.trimWhitespaceOnDelete);
		this.wordSeparators = options.get(EditorOption.wordSeparators);
		this.emptySelectionClipboard = options.get(EditorOption.emptySelectionClipboard);
		this.copyWithSyntaxHighlighting = options.get(EditorOption.copyWithSyntaxHighlighting);
		this.multiCursorMergeOverlapping = options.get(EditorOption.multiCursorMergeOverlapping);
		this.multiCursorPaste = options.get(EditorOption.multiCursorPaste);
		this.multiCursorLimit = options.get(EditorOption.multiCursorLimit);
		this.autoClosingBrackets = options.get(EditorOption.autoClosingBrackets);
		this.autoClosingComments = options.get(EditorOption.autoClosingComments);
		this.autoClosingQuotes = options.get(EditorOption.autoClosingQuotes);
		this.autoClosingDelete = options.get(EditorOption.autoClosingDelete);
		this.autoClosingOvertype = options.get(EditorOption.autoClosingOvertype);
		this.autoSurround = options.get(EditorOption.autoSurround);
		this.autoIndent = options.get(EditorOption.autoIndent);
		this.wordSegmenterLocales = options.get(EditorOption.wordSegmenterLocales);
		this.overtypeOnPaste = options.get(EditorOption.overtypeOnPaste);

		this.surroundingPairs = {};
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.insertSpaces → ${this.insertSpaces}`);
		this._electricChars = null;

		this.shouldAutoCloseBefore = {
			quote: this._getShouldAutoClose(languageId, this.autoClosingQuotes, true),
			comment: this._getShouldAutoClose(languageId, this.autoClosingComments, false),
			bracket: this._getShouldAutoClose(languageId, this.autoClosingBrackets, false),
		};

		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.lineHeight → ${this.lineHeight}`);
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.typicalHalfwidthCharacterWidth → ${this.typicalHalfwidthCharacterWidth}`);
		this.autoClosingPairs = this.languageConfigurationService.getLanguageConfiguration(languageId).getAutoClosingPairs();

		const surroundingPairs = this.languageConfigurationService.getLanguageConfiguration(languageId).getSurroundingPairs();
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): surroundingPairs → ${surroundingPairs}`);
		if (surroundingPairs) {
			for (const pair of surroundingPairs) {
				this.surroundingPairs[pair.open] = pair.close;
			}
		}

		const commentsConfiguration = this.languageConfigurationService.getLanguageConfiguration(languageId).comments;
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): commentsConfiguration → ${commentsConfiguration}`);
		consoleObservableLogger.debug(`constructor(languageId=${languageId},modelOptions=${modelOptions},configuration=${configuration},languageConfigurationService=${languageConfigurationService}): this.blockCommentStartToken → ${this.blockCommentStartToken}`);
		this.blockCommentStartToken = commentsConfiguration?.blockCommentStartToken ?? null;
	}

	public get electricChars() {
		consoleObservableLogger.debug('>>> Entering electricChars()');
		if (!this._electricChars) {
			this._electricChars = {};
			const electricChars = this.languageConfigurationService.getLanguageConfiguration(this._languageId).electricCharacter?.getElectricCharacters();
			if (electricChars) {
				for (const char of electricChars) {
					this._electricChars[char] = true;
				}
			}
		}
		consoleObservableLogger.debug('<<< Exiting electricChars()');
		return this._electricChars;
	}

	public get inputMode(): 'insert' | 'overtype' {
		return InputMode.getInputMode();
	}

	/**
	 * Should return opening bracket type to match indentation with
	 */
	public onElectricCharacter(character: string, context: LineTokens, column: number): IElectricAction | null {
		const scopedLineTokens = createScopedLineTokens(context, column - 1);
		const electricCharacterSupport = this.languageConfigurationService.getLanguageConfiguration(scopedLineTokens.languageId).electricCharacter;
		consoleObservableLogger.debug(`onElectricCharacter(character=${character},context=${context},column=${column}): electricCharacterSupport → ${electricCharacterSupport}`);
		if (!electricCharacterSupport) {
			consoleObservableLogger.debug(`>>> Entering onElectricCharacter(character=${character},context=${context},column=${column})`);
		consoleObservableLogger.debug(`<<< Exiting onElectricCharacter(character=${character},context=${context},column=${column})`);
			return null;
		}
		return electricCharacterSupport.onElectricCharacter(character, scopedLineTokens, column - scopedLineTokens.firstCharOffset);
	}

	public normalizeIndentation(str: string): string {
		consoleObservableLogger.debug(`>>> Entering normalizeIndentation(str=${str})`);
		consoleObservableLogger.debug(`<<< Exiting normalizeIndentation(str=${str})`);
		return normalizeIndentation(str, this.indentSize, this.insertSpaces);
	}

	private _getShouldAutoClose(languageId: string, autoCloseConfig: EditorAutoClosingStrategy, forQuotes: boolean): (ch: string) => boolean {
		switch (autoCloseConfig) {
			case 'beforeWhitespace':
				return autoCloseBeforeWhitespace;
			case 'languageDefined':
				return this._getLanguageDefinedShouldAutoClose(languageId, forQuotes);
			case 'always':
				return autoCloseAlways;
			case 'never':
				return autoCloseNever;
		}
	}

	private _getLanguageDefinedShouldAutoClose(languageId: string, forQuotes: boolean): (ch: string) => boolean {
		const autoCloseBeforeSet = this.languageConfigurationService.getLanguageConfiguration(languageId).getAutoCloseBeforeSet(forQuotes);
		consoleObservableLogger.debug(`_getLanguageDefinedShouldAutoClose(languageId=${languageId},forQuotes=${forQuotes}): autoCloseBeforeSet → ${autoCloseBeforeSet}`);
		return c => autoCloseBeforeSet.indexOf(c) !== -1;
	}

	/**
	 * Returns a visible column from a column.
	 * @see {@link CursorColumns}
	 */
	public visibleColumnFromColumn(model: ICursorSimpleModel, position: Position): number {
		consoleObservableLogger.debug(`>>> Entering visibleColumnFromColumn(model=${model},position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting visibleColumnFromColumn(model=${model},position=${position})`);
		return CursorColumns.visibleColumnFromColumn(model.getLineContent(position.lineNumber), position.column, this.tabSize);
	}

	/**
	 * Returns a visible column from a column.
	 * @see {@link CursorColumns}
	 */
	public columnFromVisibleColumn(model: ICursorSimpleModel, lineNumber: number, visibleColumn: number): number {
		const result = CursorColumns.columnFromVisibleColumn(model.getLineContent(lineNumber), visibleColumn, this.tabSize);
		consoleObservableLogger.debug(`columnFromVisibleColumn(model=${model},lineNumber=${lineNumber},visibleColumn=${visibleColumn}): result → ${result}`);

		const minColumn = model.getLineMinColumn(lineNumber);
		consoleObservableLogger.debug(`columnFromVisibleColumn(model=${model},lineNumber=${lineNumber},visibleColumn=${visibleColumn}): minColumn → ${minColumn}`);
		if (result < minColumn) {
			consoleObservableLogger.debug(`>>> Entering columnFromVisibleColumn(model=${model},lineNumber=${lineNumber},visibleColumn=${visibleColumn})`);
			consoleObservableLogger.debug(`<<< Exiting columnFromVisibleColumn(model=${model},lineNumber=${lineNumber},visibleColumn=${visibleColumn})`);
			return minColumn;
		}

		const maxColumn = model.getLineMaxColumn(lineNumber);
		if (result > maxColumn) {
		consoleObservableLogger.debug(`columnFromVisibleColumn(model=${model},lineNumber=${lineNumber},visibleColumn=${visibleColumn}): maxColumn → ${maxColumn}`);
			return maxColumn;
		}

		return result;
	}
}

/**
 * Represents a simple model (either the model or the view model).
 */
export interface ICursorSimpleModel {
	getLineCount(): number;
	getLineContent(lineNumber: number): string;
	getLineMinColumn(lineNumber: number): number;
	getLineMaxColumn(lineNumber: number): number;
	getLineFirstNonWhitespaceColumn(lineNumber: number): number;
	getLineLastNonWhitespaceColumn(lineNumber: number): number;
	normalizePosition(position: Position, affinity: PositionAffinity): Position;

	/**
	 * Gets the column at which indentation stops at a given line.
	 * @internal
	 */
	getLineIndentColumn(lineNumber: number): number;
}

export type PartialCursorState = CursorState | PartialModelCursorState | PartialViewCursorState;

export class CursorState {
	_cursorStateBrand: void = undefined;

	public static fromModelState(modelState: SingleCursorState): PartialModelCursorState {
		consoleObservableLogger.debug(`>>> Entering fromModelState(modelState=${modelState})`);
		consoleObservableLogger.debug(`<<< Exiting fromModelState(modelState=${modelState})`);
		return new PartialModelCursorState(modelState);
	}

	public static fromViewState(viewState: SingleCursorState): PartialViewCursorState {
		consoleObservableLogger.debug(`>>> Entering fromViewState(viewState=${viewState})`);
		consoleObservableLogger.debug(`<<< Exiting fromViewState(viewState=${viewState})`);
		return new PartialViewCursorState(viewState);
	}

	public static fromModelSelection(modelSelection: ISelection): PartialModelCursorState {
		consoleObservableLogger.debug(`>>> Entering fromModelSelection(modelSelection=${modelSelection})`);
		const selection = Selection.liftSelection(modelSelection);
		const modelState = new SingleCursorState(
			Range.fromPositions(selection.getSelectionStart()),
			SelectionStartKind.Simple, 0,
			selection.getPosition(), 0
		);
		consoleObservableLogger.debug(`fromModelSelection(modelSelection=${modelSelection}): selection → ${selection}`);
		return CursorState.fromModelState(modelState);
	}

	public static fromModelSelections(modelSelections: readonly ISelection[]): PartialModelCursorState[] {
		const states: PartialModelCursorState[] = [];
		for (let i = 0, len = modelSelections.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering fromModelSelections(modelSelections=${modelSelections})`);
			consoleObservableLogger.debug(`<<< Exiting fromModelSelections(modelSelections=${modelSelections})`);
			states[i] = this.fromModelSelection(modelSelections[i]);
		}
		return states;
	}

	readonly modelState: SingleCursorState;
	readonly viewState: SingleCursorState;

	constructor(modelState: SingleCursorState, viewState: SingleCursorState) {
		consoleObservableLogger.debug(`>>> Entering constructor(modelState=${modelState},viewState=${viewState})`);
		this.modelState = modelState;
		this.viewState = viewState;
		consoleObservableLogger.debug(`constructor(modelState=${modelState},viewState=${viewState}): this.viewState → ${this.viewState}`);
	}

	public equals(other: CursorState): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (this.viewState.equals(other.viewState) && this.modelState.equals(other.modelState));
	}
}

export class PartialModelCursorState {
	readonly modelState: SingleCursorState;
	readonly viewState: null;

	constructor(modelState: SingleCursorState) {
		consoleObservableLogger.debug(`>>> Entering constructor(modelState=${modelState})`);
		consoleObservableLogger.debug(`constructor(modelState=${modelState}): this.viewState → ${this.viewState}`);
		this.modelState = modelState;
		consoleObservableLogger.debug(`>>> Entering constructor(viewState=${viewState})`);
		this.viewState = null;
	}
}

export class PartialViewCursorState {
	readonly modelState: null;
	readonly viewState: SingleCursorState;

	constructor(viewState: SingleCursorState) {
		this.modelState = null;
		this.viewState = viewState;
		consoleObservableLogger.debug(`constructor(viewState=${viewState}): this.viewState → ${this.viewState}`);
	}
}

export const enum SelectionStartKind {
	Simple,
	Word,
	Line
}

/**
 * Represents the cursor state on either the model or on the view model.
 */
export class SingleCursorState {
	_singleCursorStateBrand: void = undefined;

	public readonly selection: Selection;

	constructor(
		public readonly selectionStart: Range,
		public readonly selectionStartKind: SelectionStartKind,
		public readonly selectionStartLeftoverVisibleColumns: number,
		public readonly position: Position,
		public readonly leftoverVisibleColumns: number,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(selectionStart=${selectionStart},selectionStartKind=${selectionStartKind},selectionStartLeftoverVisibleColumns=${selectionStartLeftoverVisibleColumns},position=${position},leftoverVisibleColumns=${leftoverVisibleColumns})`);
		this.selection = SingleCursorState._computeSelection(this.selectionStart, this.position);
	}

	public equals(other: SingleCursorState) {
		return (
			this.selectionStartLeftoverVisibleColumns === other.selectionStartLeftoverVisibleColumns
			&& this.leftoverVisibleColumns === other.leftoverVisibleColumns
			&& this.selectionStartKind === other.selectionStartKind
			&& this.position.equals(other.position)
			&& this.selectionStart.equalsRange(other.selectionStart)
		);
	}

	public hasSelection(): boolean {
		consoleObservableLogger.debug('>>> Entering hasSelection()');
		consoleObservableLogger.debug('<<< Exiting hasSelection()');
		return (!this.selection.isEmpty() || !this.selectionStart.isEmpty());
	}

	public move(inSelectionMode: boolean, lineNumber: number, column: number, leftoverVisibleColumns: number): SingleCursorState {
		if (inSelectionMode) {
			consoleObservableLogger.debug(`>>> Entering move(inSelectionMode=${inSelectionMode},lineNumber=${lineNumber},column=${column},leftoverVisibleColumns=${leftoverVisibleColumns})`);
			// move just position
			return new SingleCursorState(
				this.selectionStart,
				this.selectionStartKind,
				this.selectionStartLeftoverVisibleColumns,
				new Position(lineNumber, column),
				leftoverVisibleColumns
			);
		} else {
			// move everything
			return new SingleCursorState(
				new Range(lineNumber, column, lineNumber, column),
				SelectionStartKind.Simple,
				leftoverVisibleColumns,
				new Position(lineNumber, column),
				leftoverVisibleColumns
			);
		}
	}

	private static _computeSelection(selectionStart: Range, position: Position): Selection {
		if (selectionStart.isEmpty() || !position.isBeforeOrEqual(selectionStart.getStartPosition())) {
			consoleObservableLogger.debug(`>>> Entering _computeSelection(selectionStart=${selectionStart},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting _computeSelection(selectionStart=${selectionStart},position=${position})`);
			return Selection.fromPositions(selectionStart.getStartPosition(), position);
		} else {
			return Selection.fromPositions(selectionStart.getEndPosition(), position);
		}
	}
}

export class EditOperationResult {
	_editOperationResultBrand: void = undefined;

	readonly type: EditOperationType;
	readonly commands: Array<ICommand | null>;
	readonly shouldPushStackElementBefore: boolean;
	readonly shouldPushStackElementAfter: boolean;

	constructor(
		type: EditOperationType,
		commands: Array<ICommand | null>,
		opts: {
			shouldPushStackElementBefore: boolean;
			shouldPushStackElementAfter: boolean;
		}
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(type=${type},commands=${commands},opts=${opts})`);
		consoleObservableLogger.debug(`constructor(type=${type},commands=${commands},opts=${opts}): this.commands → ${this.commands}`);
		consoleObservableLogger.debug(`constructor(type=${type},commands=${commands},opts=${opts}): this.type → ${this.type}`);
		consoleObservableLogger.debug(`constructor(type=${type},commands=${commands},opts=${opts}): this.shouldPushStackElementAfter → ${this.shouldPushStackElementAfter}`);
		this.type = type;
		this.commands = commands;
		this.shouldPushStackElementBefore = opts.shouldPushStackElementBefore;
		this.shouldPushStackElementAfter = opts.shouldPushStackElementAfter;
	}
}

export function isQuote(ch: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isQuote(ch=${ch})`);
	return (ch === '\'' || ch === '"' || ch === '`');
}
