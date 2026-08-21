/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { groupBy } from '../../../../base/common/arrays.js';
import { CharCode } from '../../../../base/common/charCode.js';
import { dispose } from '../../../../base/common/lifecycle.js';
import { getLeadingWhitespace } from '../../../../base/common/strings.js';
import './snippetSession.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { IActiveCodeEditor } from '../../../browser/editorBrowser.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { EditOperation, ISingleEditOperation } from '../../../common/core/editOperation.js';
import { IPosition } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { Selection, SelectionDirection } from '../../../common/core/selection.js';
import { TextChange } from '../../../common/core/textChange.js';
import { ILanguageConfigurationService } from '../../../common/languages/languageConfigurationRegistry.js';
import { IIdentifiedSingleEditOperation, ITextModel, TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationOptions } from '../../../common/model/textModel.js';
import { OvertypingCapturer } from '../../suggest/browser/suggestOvertypingCapturer.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { Choice, Marker, Placeholder, SnippetParser, Text, TextmateSnippet, Variable } from './snippetParser.js';
import { ClipboardBasedVariableResolver, CommentBasedVariableResolver, CompositeSnippetVariableResolver, ModelBasedVariableResolver, RandomBasedVariableResolver, SelectionBasedVariableResolver, TimeBasedVariableResolver, WorkspaceBasedVariableResolver } from './snippetVariables.js';
import { EditSources, TextModelEditSource } from '../../../common/textModelEditSource.js';

export class OneSnippet {

	private _placeholderDecorations?: Map<Placeholder, string>;
	private _placeholderGroups: Placeholder[][];
	private _offset: number = -1;
	_placeholderGroupsIdx: number;
	_nestingLevel: number = 1;

	private static readonly _decor = {
		active: ModelDecorationOptions.register({ description: 'snippet-placeholder-1', stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges, className: 'snippet-placeholder' }),
		inactive: ModelDecorationOptions.register({ description: 'snippet-placeholder-2', stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges, className: 'snippet-placeholder' }),
		activeFinal: ModelDecorationOptions.register({ description: 'snippet-placeholder-3', stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges, className: 'finish-snippet-placeholder' }),
		inactiveFinal: ModelDecorationOptions.register({ description: 'snippet-placeholder-4', stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges, className: 'finish-snippet-placeholder' }),
	};

	constructor(
		private readonly _editor: IActiveCodeEditor,
		private readonly _snippet: TextmateSnippet,
		private readonly _snippetLineLeadingWhitespace: string
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_snippet=${_snippet},_snippetLineLeadingWhitespace=${_snippetLineLeadingWhitespace})`);
		this._placeholderGroups = groupBy(_snippet.placeholders, Placeholder.compareByIndex);
		this._placeholderGroupsIdx = -1;
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_snippet=${_snippet},_snippetLineLeadingWhitespace=${_snippetLineLeadingWhitespace}): this._placeholderGroupsIdx → ${this._placeholderGroupsIdx}`);
	}

	initialize(textChange: TextChange): void {
		consoleObservableLogger.debug(`>>> Entering initialize(textChange=${textChange})`);
		consoleObservableLogger.debug(`initialize(textChange=${textChange}): this._offset → ${this._offset}`);
		this._offset = textChange.newPosition;
	}

	dispose(): void {
		if (this._placeholderDecorations) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this._editor.removeDecorations([...this._placeholderDecorations.values()]);
		}
		this._placeholderGroups.length = 0;
	}

	private _initDecorations(): void {

		if (this._offset === -1) {
			consoleObservableLogger.debug('>>> Entering _initDecorations()');
			throw new Error(`Snippet not initialized!`);
		}

		if (this._placeholderDecorations) {
			// already initialized
			return;
		}

		this._placeholderDecorations = new Map<Placeholder, string>();
		const model = this._editor.getModel();

		consoleObservableLogger.debug(`_initDecorations(): model → ${model}`);
		this._editor.changeDecorations(accessor => {
			// create a decoration for each placeholder
			for (const placeholder of this._snippet.placeholders) {
				const placeholderOffset = this._snippet.offset(placeholder);
				consoleObservableLogger.debug(`_initDecorations(): placeholderOffset → ${placeholderOffset}`);
				const placeholderLen = this._snippet.fullLen(placeholder);
				const range = Range.fromPositions(
					model.getPositionAt(this._offset + placeholderOffset),
					model.getPositionAt(this._offset + placeholderOffset + placeholderLen)
				);
				const options = placeholder.isFinalTabstop ? OneSnippet._decor.inactiveFinal : OneSnippet._decor.inactive;
				consoleObservableLogger.debug(`_initDecorations(): placeholderLen → ${placeholderLen}`);
				const handle = accessor.addDecoration(range, options);
				this._placeholderDecorations!.set(placeholder, handle);
				consoleObservableLogger.debug(`_initDecorations(): handle → ${handle}`);
			}
		});
	}

	move(fwd: boolean | undefined): Selection[] {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering move(fwd=${fwd})`);
			consoleObservableLogger.debug(`<<< Exiting move(fwd=${fwd})`);
			return [];
		}

		this._initDecorations();

		const model = this._editor.getModel();
		consoleObservableLogger.debug(`move(fwd=${fwd}): model → ${model}`);

		// Transform placeholder text if necessary
		if (this._placeholderGroupsIdx >= 0) {
			const operations: ISingleEditOperation[] = [];

			for (const placeholder of this._placeholderGroups[this._placeholderGroupsIdx]) {
				// Check if the placeholder has a transformation
				if (placeholder.transform) {
					const id = this._placeholderDecorations!.get(placeholder);
					const range = id ? model.getDecorationRange(id) : null;
					if (range) {
						const currentValue = model.getValueInRange(range);
						consoleObservableLogger.debug(`move(fwd=${fwd}): currentValue → ${currentValue}`);
						const transformedValueLines = placeholder.transform.resolve(currentValue).split(/\r\n|\r|\n/);
						consoleObservableLogger.debug(`move(fwd=${fwd}): transformedValueLines → ${transformedValueLines}`);
						// fix indentation for transformed lines
						for (let i = 1; i < transformedValueLines.length; i++) {
							transformedValueLines[i] = model.normalizeIndentation(this._snippetLineLeadingWhitespace + transformedValueLines[i]);
						}
						operations.push(EditOperation.replace(range, transformedValueLines.join(model.getEOL())));
					}
				}
			}
			if (operations.length > 0) {
				this._editor.executeEdits('snippet.placeholderTransform', operations);
			}

		}

		let couldSkipThisPlaceholder = false;
		consoleObservableLogger.debug(`move(fwd=${fwd}): couldSkipThisPlaceholder → ${couldSkipThisPlaceholder}`);
		if (fwd === true && this._placeholderGroupsIdx < this._placeholderGroups.length - 1) {
			this._placeholderGroupsIdx += 1;
			couldSkipThisPlaceholder = true;

		} else if (fwd === false && this._placeholderGroupsIdx > 0) {
			this._placeholderGroupsIdx -= 1;
			couldSkipThisPlaceholder = true;

		} else {
			// the selection of the current placeholder might
			// not acurate any more -> simply restore it
		}

		const newSelections = model.changeDecorations(accessor => {

			const activePlaceholders = new Set<Placeholder>();

			// change stickiness to always grow when typing at its edges
			// because these decorations represent the currently active
			// tabstop.
			// Special case #1: reaching the final tabstop
			// Special case #2: placeholders enclosing active placeholders
			const selections: Selection[] = [];
			for (const placeholder of this._placeholderGroups[this._placeholderGroupsIdx]) {
				consoleObservableLogger.debug(`move(fwd=${fwd}): activePlaceholders → ${activePlaceholders}`);
				const id = this._placeholderDecorations!.get(placeholder);
				const range = id ? model.getDecorationRange(id) : null;
				consoleObservableLogger.debug(`move(fwd=${fwd}): range → ${range}`);

				// consider to skip this placeholder index when the decoration
				// range is empty but when the placeholder wasn't. that's a strong
				// hint that the placeholder has been deleted. (all placeholder must match this)
				couldSkipThisPlaceholder = couldSkipThisPlaceholder && this._hasPlaceholderBeenCollapsed(placeholder);

				if (!id || !range) {
					continue;
				}
				selections.push(new Selection(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn));

				accessor.changeDecorationOptions(id, placeholder.isFinalTabstop ? OneSnippet._decor.activeFinal : OneSnippet._decor.active);
				activePlaceholders.add(placeholder);

				for (const enclosingPlaceholder of this._snippet.enclosingPlaceholders(placeholder)) {
					const id = this._placeholderDecorations!.get(enclosingPlaceholder);
					consoleObservableLogger.debug(`move(fwd=${fwd}): id → ${id}`);
					if (id) {
						accessor.changeDecorationOptions(id, enclosingPlaceholder.isFinalTabstop ? OneSnippet._decor.activeFinal : OneSnippet._decor.active);
						activePlaceholders.add(enclosingPlaceholder);
					}
				}
			}

			// change stickness to never grow when typing at its edges
			// so that in-active tabstops never grow
			for (const [placeholder, id] of this._placeholderDecorations!) {
				if (!activePlaceholders.has(placeholder)) {
					accessor.changeDecorationOptions(id, placeholder.isFinalTabstop ? OneSnippet._decor.inactiveFinal : OneSnippet._decor.inactive);
				}
			}

			return selections;
		});

		return !couldSkipThisPlaceholder ? newSelections ?? [] : this.move(fwd);
	}

	private _hasPlaceholderBeenCollapsed(placeholder: Placeholder): boolean {
		// A placeholder is empty when it wasn't empty when authored but
		// when its tracking decoration is empty. This also applies to all
		// potential parent placeholders
		const model = this._editor.getModel();
		consoleObservableLogger.debug(`_hasPlaceholderBeenCollapsed(placeholder=${placeholder}): model → ${model}`);
		let marker: Marker | undefined = placeholder;
		while (marker) {
			consoleObservableLogger.debug(`>>> Entering _hasPlaceholderBeenCollapsed(placeholder=${placeholder})`);
			if (marker instanceof Placeholder) {
				const id = this._placeholderDecorations!.get(marker);
				consoleObservableLogger.debug(`_hasPlaceholderBeenCollapsed(placeholder=${placeholder}): id → ${id}`);
				const range = id ? model.getDecorationRange(id) : null;
				if ((!range || range.isEmpty()) && marker.toString().length > 0) {
					return true;
				}
			}
			marker = marker.parent;
		}
		return false;
	}

	get isAtFirstPlaceholder() {
		consoleObservableLogger.debug('>>> Entering isAtFirstPlaceholder()');
		consoleObservableLogger.debug('<<< Exiting isAtFirstPlaceholder()');
		return this._placeholderGroupsIdx <= 0 || this._placeholderGroups.length === 0;
	}

	get isAtLastPlaceholder() {
		consoleObservableLogger.debug('>>> Entering isAtLastPlaceholder()');
		consoleObservableLogger.debug('<<< Exiting isAtLastPlaceholder()');
		return this._placeholderGroupsIdx === this._placeholderGroups.length - 1;
	}

	get hasPlaceholder() {
		consoleObservableLogger.debug('>>> Entering hasPlaceholder()');
		consoleObservableLogger.debug('<<< Exiting hasPlaceholder()');
		return this._snippet.placeholders.length > 0;
	}

	/**
	 * A snippet is trivial when it has no placeholder or only a final placeholder at
	 * its very end
	 */
	get isTrivialSnippet(): boolean {
		if (this._snippet.placeholders.length === 0) {
			return true;
		}
		if (this._snippet.placeholders.length === 1) {
			const [placeholder] = this._snippet.placeholders;
			if (placeholder.isFinalTabstop) {
				if (this._snippet.rightMostDescendant === placeholder) {
					return true;
				}
			}
		}
		return false;
	}

	computePossibleSelections() {
		consoleObservableLogger.debug('>>> Entering computePossibleSelections()');
		const result = new Map<number, Range[]>();
		for (const placeholdersWithEqualIndex of this._placeholderGroups) {
			let ranges: Range[] | undefined;

			for (const placeholder of placeholdersWithEqualIndex) {
				if (placeholder.isFinalTabstop) {
					// ignore those
					break;
				}

				if (!ranges) {
					ranges = [];
					result.set(placeholder.index, ranges);
				}

				const id = this._placeholderDecorations!.get(placeholder)!;
				consoleObservableLogger.debug(`computePossibleSelections(): id → ${id}`);
				const range = this._editor.getModel().getDecorationRange(id);
				consoleObservableLogger.debug(`computePossibleSelections(): range → ${range}`);
				if (!range) {
					// one of the placeholder lost its decoration and
					// therefore we bail out and pretend the placeholder
					// (with its mirrors) doesn't exist anymore.
					result.delete(placeholder.index);
					break;
				}

				ranges.push(range);
			}
		}
		consoleObservableLogger.debug(`computePossibleSelections(): result → ${result}`);
		return result;
	}

	get activeChoice(): { choice: Choice; range: Range } | undefined {
		if (!this._placeholderDecorations) {
			return undefined;
		}
		const placeholder = this._placeholderGroups[this._placeholderGroupsIdx][0];
		if (!placeholder?.choice) {
			return undefined;
		}
		const id = this._placeholderDecorations.get(placeholder);
		if (!id) {
			return undefined;
		}
		const range = this._editor.getModel().getDecorationRange(id);
		if (!range) {
			return undefined;
		}
		return { range, choice: placeholder.choice };
	}

	get hasChoice(): boolean {
		let result = false;
		this._snippet.walk(marker => {
			result = marker instanceof Choice;
			return !result;
		});
		return result;
	}

	get activePlaceholderCount(): number {
		return this._placeholderGroupsIdx < 0 ? 0 : this._placeholderGroups[this._placeholderGroupsIdx].length;
	}

	merge(others: OneSnippet[]): void {

		const model = this._editor.getModel();
		consoleObservableLogger.debug(`merge(others=${others}): model → ${model}`);
		this._nestingLevel *= 10;

		this._editor.changeDecorations(accessor => {
		consoleObservableLogger.debug(`>>> Entering merge(others=${others})`);

			// For each active placeholder take one snippet and merge it
			// in that the placeholder (can be many for `$1foo$1foo`). Because
			// everything is sorted by editor selection we can simply remove
			// elements from the beginning of the array
			for (const placeholder of this._placeholderGroups[this._placeholderGroupsIdx]) {
				const nested = others.shift()!;
				consoleObservableLogger.debug(`merge(others=${others}): nested → ${nested}`);
				console.assert(nested._offset !== -1);
				console.assert(!nested._placeholderDecorations);

				// Massage placeholder-indicies of the nested snippet to be
				// sorted right after the insertion point. This ensures we move
				// through the placeholders in the correct order
				const indexLastPlaceholder = nested._snippet.placeholderInfo.last!.index;

				for (const nestedPlaceholder of nested._snippet.placeholderInfo.all) {
					if (nestedPlaceholder.isFinalTabstop) {
						nestedPlaceholder.index = placeholder.index + ((indexLastPlaceholder + 1) / this._nestingLevel);
					} else {
						nestedPlaceholder.index = placeholder.index + (nestedPlaceholder.index / this._nestingLevel);
					}
				}
				this._snippet.replace(placeholder, nested._snippet.children);

				// Remove the placeholder at which position are inserting
				// the snippet and also remove its decoration.
				const id = this._placeholderDecorations!.get(placeholder)!;
				consoleObservableLogger.debug(`merge(others=${others}): id → ${id}`);
				accessor.removeDecoration(id);
				this._placeholderDecorations!.delete(placeholder);

				// For each *new* placeholder we create decoration to monitor
				// how and if it grows/shrinks.
				for (const placeholder of nested._snippet.placeholders) {
					const placeholderOffset = nested._snippet.offset(placeholder);
					consoleObservableLogger.debug(`merge(others=${others}): placeholderOffset → ${placeholderOffset}`);
					const placeholderLen = nested._snippet.fullLen(placeholder);
					const range = Range.fromPositions(
						model.getPositionAt(nested._offset + placeholderOffset),
						model.getPositionAt(nested._offset + placeholderOffset + placeholderLen)
					);
					const handle = accessor.addDecoration(range, OneSnippet._decor.inactive);
					consoleObservableLogger.debug(`merge(others=${others}): placeholderLen → ${placeholderLen}`);
					consoleObservableLogger.debug(`merge(others=${others}): handle → ${handle}`);
					this._placeholderDecorations!.set(placeholder, handle);
				}
			}

			// Renormalize fractional placeholder indicies back to small integers.
			// Without this, deeply nested merges (~16+ levels) lose floating-point
			// precision so distinct placeholders collapse onto the same index and
			// produce phantom cursors. #279349
			this._renormalizePlaceholderIndices();

			// Last, re-create the placeholder groups by sorting placeholders by their index.
			this._placeholderGroups = groupBy(this._snippet.placeholders, Placeholder.compareByIndex);
		});
		consoleObservableLogger.debug(`<<< Exiting merge(others=${others})`);
		consoleObservableLogger.debug(`>>> Entering merge(template=${template},options=${options})`);
		const startTime: number = Date.now();
		consoleObservableLogger.info(`merge(template,options)=${template},${options}: update operation took ${Date.now() - startTime} ms`);
		consoleObservableLogger.debug(`<<< Exiting merge(template=${template},options=${options})`);
	}

	private _renormalizePlaceholderIndices(): void {
		const placeholders = this._snippet.placeholders;
		const uniqueIndices = new Set<number>();
		consoleObservableLogger.debug(`_renormalizePlaceholderIndices(): uniqueIndices → ${uniqueIndices}`);
		consoleObservableLogger.debug('>>> Entering _renormalizePlaceholderIndices()');
		for (const placeholder of placeholders) {
			if (!placeholder.isFinalTabstop) {
				uniqueIndices.add(placeholder.index);
			}
		}
		const sorted = [...uniqueIndices].sort((a, b) => a - b);
		consoleObservableLogger.debug(`_renormalizePlaceholderIndices(): sorted → ${sorted}`);
		const remap = new Map<number, number>();
		for (let i = 0; i < sorted.length; i++) {
			remap.set(sorted[i], i + 1);
		}
		for (const placeholder of placeholders) {
			if (!placeholder.isFinalTabstop) {
				placeholder.index = remap.get(placeholder.index)!;
			}
		}
		this._nestingLevel = 1;
		consoleObservableLogger.debug(`_renormalizePlaceholderIndices(): remap → ${remap}`);
	}

	getEnclosingRange(): Range | undefined {
		let result: Range | undefined;
		const model = this._editor.getModel();
		consoleObservableLogger.debug(`getEnclosingRange(): model → ${model}`);
		consoleObservableLogger.debug('>>> Entering getEnclosingRange()');
		for (const decorationId of this._placeholderDecorations!.values()) {
			const placeholderRange = model.getDecorationRange(decorationId) ?? undefined;
			if (!result) {
				consoleObservableLogger.debug(`getEnclosingRange(): placeholderRange → ${placeholderRange}`);
				result = placeholderRange;
			} else {
				result = result.plusRange(placeholderRange!);
			}
		}
		consoleObservableLogger.debug('<<< Exiting getEnclosingRange()');
		return result;
	}
}

export interface ISnippetSessionInsertOptions {
	overwriteBefore: number;
	overwriteAfter: number;
	adjustWhitespace: boolean;
	clipboardText: string | undefined;
	overtypingCapturer: OvertypingCapturer | undefined;
}

const _defaultOptions: ISnippetSessionInsertOptions = {
	overwriteBefore: 0,
	overwriteAfter: 0,
	adjustWhitespace: true,
	clipboardText: undefined,
	overtypingCapturer: undefined
};

export interface ISnippetEdit {
	range: Range;
	template: string;
	keepWhitespace?: boolean;
}

export class SnippetSession {

	static adjustWhitespace(model: ITextModel, position: IPosition, adjustIndentation: boolean, snippet: TextmateSnippet, filter?: Set<Marker>): string {
		const line = model.getLineContent(position.lineNumber);
		consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): line → ${line}`);
		const lineLeadingWhitespace = getLeadingWhitespace(line, 0, position.column - 1);
		consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): lineLeadingWhitespace → ${lineLeadingWhitespace}`);

		// the snippet as inserted
		let snippetTextString: string | undefined;

		snippet.walk(marker => {
			consoleObservableLogger.debug(`>>> Entering adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter})`);
			// all text elements that are not inside choice
			if (!(marker instanceof Text) || marker.parent instanceof Choice) {
				return true;
			}

			// check with filter (iff provided)
			if (filter && !filter.has(marker)) {
				return true;
			}

			const lines = marker.value.split(/\r\n|\r|\n/);
			consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): lines → ${lines}`);

			if (adjustIndentation) {
				// adjust indentation of snippet test
				// -the snippet-start doesn't get extra-indented (lineLeadingWhitespace), only normalized
				// -all N+1 lines get extra-indented and normalized
				// -the text start get extra-indented and normalized when following a linebreak
				const offset = snippet.offset(marker);
				consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): offset → ${offset}`);
				if (offset === 0) {
					// snippet start
					lines[0] = model.normalizeIndentation(lines[0]);

				} else {
					// check if text start is after a linebreak
					snippetTextString = snippetTextString ?? snippet.toString();
					const prevChar = snippetTextString.charCodeAt(offset - 1);
					consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): prevChar → ${prevChar}`);
					if (prevChar === CharCode.LineFeed || prevChar === CharCode.CarriageReturn) {
						lines[0] = model.normalizeIndentation(lineLeadingWhitespace + lines[0]);
					}
				}
				for (let i = 1; i < lines.length; i++) {
					lines[i] = model.normalizeIndentation(lineLeadingWhitespace + lines[i]);
				}
			}

			const newValue = lines.join(model.getEOL());
			consoleObservableLogger.debug(`adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter}): newValue → ${newValue}`);
			if (newValue !== marker.value) {
				marker.parent.replace(marker, [new Text(newValue)]);
				snippetTextString = undefined;
			consoleObservableLogger.debug(`<<< Exiting adjustWhitespace(model=${model},position=${position},adjustIndentation=${adjustIndentation},snippet=${snippet},filter=${filter})`);
			}
			return true;
		});

		return lineLeadingWhitespace;
	}

	static adjustSelection(model: ITextModel, selection: Selection, overwriteBefore: number, overwriteAfter: number): Selection {
		if (overwriteBefore !== 0 || overwriteAfter !== 0) {
			consoleObservableLogger.debug(`>>> Entering adjustSelection(model=${model},selection=${selection},overwriteBefore=${overwriteBefore},overwriteAfter=${overwriteAfter})`);
			// overwrite[Before|After] is compute using the position, not the whole
			// selection. therefore we adjust the selection around that position
			const { positionLineNumber, positionColumn } = selection;
			const positionColumnBefore = positionColumn - overwriteBefore;
			const positionColumnAfter = positionColumn + overwriteAfter;

			const range = model.validateRange({
				startLineNumber: positionLineNumber,
				startColumn: positionColumnBefore,
				endLineNumber: positionLineNumber,
				endColumn: positionColumnAfter
			});

			selection = Selection.createWithDirection(
				range.startLineNumber, range.startColumn,
				range.endLineNumber, range.endColumn,
				selection.getDirection()
			);
		}
		return selection;
	}

	static createEditsAndSnippetsFromSelections(editor: IActiveCodeEditor, template: string, overwriteBefore: number, overwriteAfter: number, enforceFinalTabstop: boolean, adjustWhitespace: boolean, clipboardText: string | undefined, overtypingCapturer: OvertypingCapturer | undefined, languageConfigurationService: ILanguageConfigurationService): { edits: IIdentifiedSingleEditOperation[]; snippets: OneSnippet[] } {
		const edits: IIdentifiedSingleEditOperation[] = [];
		const snippets: OneSnippet[] = [];

		if (!editor.hasModel()) {
			return { edits, snippets };
		}
		const model = editor.getModel();

		const workspaceService = editor.invokeWithinContext(accessor => accessor.get(IWorkspaceContextService));
		const modelBasedVariableResolver = editor.invokeWithinContext(accessor => new ModelBasedVariableResolver(accessor.get(ILabelService), model));
		const readClipboardText = () => clipboardText;

		// know what text the overwrite[Before|After] extensions
		// of the primary cursor have selected because only when
		// secondary selections extend to the same text we can grow them
		const firstBeforeText = model.getValueInRange(SnippetSession.adjustSelection(model, editor.getSelection(), overwriteBefore, 0));
		const firstAfterText = model.getValueInRange(SnippetSession.adjustSelection(model, editor.getSelection(), 0, overwriteAfter));

		// remember the first non-whitespace column to decide if
		// `keepWhitespace` should be overruled for secondary selections
		const firstLineFirstNonWhitespace = model.getLineFirstNonWhitespaceColumn(editor.getSelection().positionLineNumber);

		// sort selections by their start position but remeber
		// the original index. that allows you to create correct
		// offset-based selection logic without changing the
		// primary selection
		const indexedSelections = editor.getSelections()
			.map((selection, idx) => ({ selection, idx }))
			.sort((a, b) => Range.compareRangesUsingStarts(a.selection, b.selection));

		for (const { selection, idx } of indexedSelections) {

			// extend selection with the `overwriteBefore` and `overwriteAfter` and then
			// compare if this matches the extensions of the primary selection
			let extensionBefore = SnippetSession.adjustSelection(model, selection, overwriteBefore, 0);
			let extensionAfter = SnippetSession.adjustSelection(model, selection, 0, overwriteAfter);
			if (firstBeforeText !== model.getValueInRange(extensionBefore)) {
				extensionBefore = selection;
			}
			if (firstAfterText !== model.getValueInRange(extensionAfter)) {
				extensionAfter = selection;
			}

			// merge the before and after selection into one
			const snippetSelection = selection
				.setStartPosition(extensionBefore.startLineNumber, extensionBefore.startColumn)
				.setEndPosition(extensionAfter.endLineNumber, extensionAfter.endColumn);

			const snippet = new SnippetParser().parse(template, true, enforceFinalTabstop);

			// adjust the template string to match the indentation and
			// whitespace rules of this insert location (can be different for each cursor)
			// happens when being asked for (default) or when this is a secondary
			// cursor and the leading whitespace is different
			const start = snippetSelection.getStartPosition();
			const snippetLineLeadingWhitespace = SnippetSession.adjustWhitespace(
				model, start,
				adjustWhitespace || (idx > 0 && firstLineFirstNonWhitespace !== model.getLineFirstNonWhitespaceColumn(selection.positionLineNumber)),
				snippet,
			);

			snippet.resolveVariables(new CompositeSnippetVariableResolver([
				modelBasedVariableResolver,
				new ClipboardBasedVariableResolver(readClipboardText, idx, indexedSelections.length, editor.getOption(EditorOption.multiCursorPaste) === 'spread'),
				new SelectionBasedVariableResolver(model, selection, idx, overtypingCapturer),
				new CommentBasedVariableResolver(model, selection, languageConfigurationService),
				new TimeBasedVariableResolver,
				new WorkspaceBasedVariableResolver(workspaceService),
				new RandomBasedVariableResolver,
			]));

			// store snippets with the index of their originating selection.
			// that ensures the primary cursor stays primary despite not being
			// the one with lowest start position
			edits[idx] = EditOperation.replace(snippetSelection, snippet.toString());
			edits[idx].identifier = { major: idx, minor: 0 }; // mark the edit so only our undo edits will be used to generate end cursors
			edits[idx]._isTracked = true;
			snippets[idx] = new OneSnippet(editor, snippet, snippetLineLeadingWhitespace);
		}

		return { edits, snippets };
	}

	static createEditsAndSnippetsFromEdits(editor: IActiveCodeEditor, snippetEdits: ISnippetEdit[], enforceFinalTabstop: boolean, adjustWhitespace: boolean, clipboardText: string | undefined, overtypingCapturer: OvertypingCapturer | undefined, languageConfigurationService: ILanguageConfigurationService): { edits: IIdentifiedSingleEditOperation[]; snippets: OneSnippet[] } {

		if (!editor.hasModel() || snippetEdits.length === 0) {
			return { edits: [], snippets: [] };
		}

		const edits: IIdentifiedSingleEditOperation[] = [];
		const model = editor.getModel();

		const parser = new SnippetParser();
		const snippet = new TextmateSnippet();

		const modelBasedVariableResolver = editor.invokeWithinContext(accessor => new ModelBasedVariableResolver(accessor.get(ILabelService), model));
		const timeBasedVariableResolver = new TimeBasedVariableResolver;
		const workspaceBasedVariableResolver = new WorkspaceBasedVariableResolver(editor.invokeWithinContext(accessor => accessor.get(IWorkspaceContextService)));
		const randomBasedVariableResolver = new RandomBasedVariableResolver;
		const readClipboardText = () => clipboardText;
		const clipboardSpread = editor.getOption(EditorOption.multiCursorPaste) === 'spread';

		// keep caller's original index so $CURSOR_INDEX/$CURSOR_NUMBER reflect input order, not range-sorted order
		const indexedSnippetEdits = snippetEdits
			.map((edit, idx) => ({ edit, idx }))
			.sort((a, b) => Range.compareRangesUsingStarts(a.edit.range, b.edit.range));

		let offset = 0;
		for (let i = 0; i < indexedSnippetEdits.length; i++) {
			const { edit: { range, template, keepWhitespace }, idx } = indexedSnippetEdits[i];

			// gaps between snippet edits are appended as text nodes. this
			// ensures placeholder-offsets are later correct
			if (i > 0) {
				const lastRange = indexedSnippetEdits[i - 1].edit.range;
				const textRange = Range.fromPositions(lastRange.getEndPosition(), range.getStartPosition());
				const textNode = new Text(model.getValueInRange(textRange));
				snippet.appendChild(textNode);
				offset += textNode.value.length;
			}

			// snapshot already-resolved variables so this edit's resolver only touches
			// (a) variables in the newly parsed fragment and (b) clones backfilled by
			// parseFragment into earlier placeholders sharing the same index (#206121)
			const preExistingVariables = new Set<Variable>();
			snippet.walk(marker => {
				if (marker instanceof Variable) {
					preExistingVariables.add(marker);
				}
				return true;
			});

			const newNodes = parser.parseFragment(template, snippet);
			SnippetSession.adjustWhitespace(model, range.getStartPosition(), keepWhitespace !== undefined ? !keepWhitespace : adjustWhitespace, snippet, new Set(newNodes));

			const editSelection = Selection.fromRange(range, SelectionDirection.LTR);
			const editResolver = new CompositeSnippetVariableResolver([
				modelBasedVariableResolver,
				new ClipboardBasedVariableResolver(readClipboardText, idx, indexedSnippetEdits.length, clipboardSpread),
				new SelectionBasedVariableResolver(model, editSelection, idx, overtypingCapturer),
				new CommentBasedVariableResolver(model, editSelection, languageConfigurationService),
				timeBasedVariableResolver,
				workspaceBasedVariableResolver,
				randomBasedVariableResolver,
			]);

			snippet.walk(marker => {
				if (marker instanceof Variable && !preExistingVariables.has(marker)) {
					marker.resolve(editResolver);
				}
				return true;
			});

			const snippetText = snippet.toString();
			const snippetFragmentText = snippetText.slice(offset);
			offset = snippetText.length;

			// make edit
			const edit: IIdentifiedSingleEditOperation = EditOperation.replace(range, snippetFragmentText);
			edit.identifier = { major: i, minor: 0 }; // mark the edit so only our undo edits will be used to generate end cursors
			edit._isTracked = true;
			edits.push(edit);
		}

		//
		parser.ensureFinalTabstop(snippet, enforceFinalTabstop, true);

		return {
			edits,
			snippets: [new OneSnippet(editor, snippet, '')]
		};
	}

	private readonly _templateMerges: [number, number, string | ISnippetEdit[]][] = [];
	private _snippets: OneSnippet[] = [];

	constructor(
		private readonly _editor: IActiveCodeEditor,
		private readonly _template: string | ISnippetEdit[],
		private readonly _options: ISnippetSessionInsertOptions = _defaultOptions,
		@ILanguageConfigurationService private readonly _languageConfigurationService: ILanguageConfigurationService
	) { }

	dispose(): void {
		dispose(this._snippets);
	}

	_logInfo(): string {
		consoleObservableLogger.debug('>>> Entering _logInfo()');
		consoleObservableLogger.debug('<<< Exiting _logInfo()');
		return `template="${this._template}", merged_templates="${this._templateMerges.join(' -> ')}"`;
	}

	insert(editReason?: TextModelEditSource): void {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering insert(editReason=${editReason})`);
			consoleObservableLogger.debug(`<<< Exiting insert(editReason=${editReason})`);
			return;
		}

		// make insert edit and start with first selections
		const { edits, snippets } = typeof this._template === 'string'
			? SnippetSession.createEditsAndSnippetsFromSelections(this._editor, this._template, this._options.overwriteBefore, this._options.overwriteAfter, false, this._options.adjustWhitespace, this._options.clipboardText, this._options.overtypingCapturer, this._languageConfigurationService)
			: SnippetSession.createEditsAndSnippetsFromEdits(this._editor, this._template, false, this._options.adjustWhitespace, this._options.clipboardText, this._options.overtypingCapturer, this._languageConfigurationService);

		this._snippets = snippets;

		consoleObservableLogger.debug(`insert(editReason=${editReason}): this._snippets → ${this._snippets}`);
		this._editor.executeEdits(editReason ?? EditSources.snippet(), edits, _undoEdits => {
			// Sometimes, the text buffer will remove automatic whitespace when doing any edits,
			// so we need to look only at the undo edits relevant for us.
			// Our edits have an identifier set so that's how we can distinguish them
			const undoEdits = _undoEdits.filter(edit => !!edit.identifier);
			consoleObservableLogger.debug(`insert(editReason=${editReason}): undoEdits → ${undoEdits}`);
			for (let idx = 0; idx < snippets.length; idx++) {
				snippets[idx].initialize(undoEdits[idx].textChange);
			}

			if (this._snippets[0].hasPlaceholder) {
				return this._move(true);
			} else {
				return undoEdits
					.map(edit => Selection.fromPositions(edit.range.getEndPosition()));
			}
		});
		this._editor.revealRange(this._editor.getSelections()[0]);
	}

	merge(template: string, options: ISnippetSessionInsertOptions = _defaultOptions): void {
		if (!this._editor.hasModel()) {
			return;
		}
		this._templateMerges.push([this._snippets[0]._nestingLevel, this._snippets[0]._placeholderGroupsIdx, template]);
		const { edits, snippets } = SnippetSession.createEditsAndSnippetsFromSelections(this._editor, template, options.overwriteBefore, options.overwriteAfter, true, options.adjustWhitespace, options.clipboardText, options.overtypingCapturer, this._languageConfigurationService);

		this._editor.executeEdits('snippet', edits, _undoEdits => {
			// Sometimes, the text buffer will remove automatic whitespace when doing any edits,
			// so we need to look only at the undo edits relevant for us.
			// Our edits have an identifier set so that's how we can distinguish them
			const undoEdits = _undoEdits.filter(edit => !!edit.identifier);
			consoleObservableLogger.debug(`merge(template=${template},options=${options}): undoEdits → ${undoEdits}`);
			for (let idx = 0; idx < snippets.length; idx++) {
				snippets[idx].initialize(undoEdits[idx].textChange);
			}

			// Trivial snippets have no placeholder or are just the final placeholder. That means they
			// are just text insertions and we don't need to merge the nested snippet into the existing
			// snippet
			const isTrivialSnippet = snippets[0].isTrivialSnippet;
			// Only merge when each active placeholder occurrence has a matching nested snippet.
			// Cursor normalization or external selection changes can collapse selections, leaving
			// fewer nested snippets than placeholder occurrences and previously crashing the merge.
			const canMergeSnippets = snippets.length === this._snippets.reduce((count, snippet) => count + snippet.activePlaceholderCount, 0);
			consoleObservableLogger.debug(`merge(template=${template},options=${options}): canMergeSnippets → ${canMergeSnippets}`);
			if (!isTrivialSnippet && canMergeSnippets) {
				for (const snippet of this._snippets) {
					snippet.merge(snippets);
				}
				consoleObservableLogger.info(`merge(template,options)=${template},${options}: update operation took ${Date.now() - startTime} ms`);
				console.assert(snippets.length === 0);
			}

			if (this._snippets[0].hasPlaceholder && !isTrivialSnippet && canMergeSnippets) {
				return this._move(undefined);
			} else {
				return undoEdits.map(edit => Selection.fromPositions(edit.range.getEndPosition()));
			}
		});
	}

	next(): void {
		const newSelections = this._move(true);
		consoleObservableLogger.debug(`next(): newSelections → ${newSelections}`);
		consoleObservableLogger.debug('>>> Entering next()');
		if (newSelections.length > 0) {
			this._editor.setSelections(newSelections);
			this._editor.revealPositionInCenterIfOutsideViewport(newSelections[0].getPosition());
			consoleObservableLogger.debug('<<< Exiting next()');
		}
	}

	prev(): void {
		const newSelections = this._move(false);
		consoleObservableLogger.debug(`prev(): newSelections → ${newSelections}`);
		consoleObservableLogger.debug('>>> Entering prev()');
		if (newSelections.length > 0) {
			this._editor.setSelections(newSelections);
			this._editor.revealPositionInCenterIfOutsideViewport(newSelections[0].getPosition());
			consoleObservableLogger.debug('<<< Exiting prev()');
		}
	}

	private _move(fwd: boolean | undefined): Selection[] {
		const selections: Selection[] = [];
		for (const snippet of this._snippets) {
			consoleObservableLogger.debug(`>>> Entering _move(fwd=${fwd})`);
			const oneSelection = snippet.move(fwd);
			selections.push(...oneSelection);
			consoleObservableLogger.debug(`<<< Exiting _move(fwd=${fwd})`);
			consoleObservableLogger.debug(`_move(fwd=${fwd}): oneSelection → ${oneSelection}`);
		}
		return selections;
	}

	get isAtFirstPlaceholder() {
		return this._snippets[0].isAtFirstPlaceholder;
	}

	get isAtLastPlaceholder() {
		return this._snippets[0].isAtLastPlaceholder;
	}

	get hasPlaceholder() {
		return this._snippets[0].hasPlaceholder;
	}

	get hasChoice(): boolean {
		return this._snippets[0].hasChoice;
	}

	get activeChoice(): { choice: Choice; range: Range } | undefined {
		return this._snippets[0].activeChoice;
	}

	isSelectionWithinPlaceholders(): boolean {

		if (!this.hasPlaceholder) {
			consoleObservableLogger.debug('>>> Entering isSelectionWithinPlaceholders()');
			consoleObservableLogger.debug('<<< Exiting isSelectionWithinPlaceholders()');
			return false;
		}

		const selections = this._editor.getSelections();
		consoleObservableLogger.debug(`isSelectionWithinPlaceholders(): selections → ${selections}`);
		if (selections.length < this._snippets.length) {
			// this means we started snippet mode with N
			// selections and have M (N > M) selections.
			// So one snippet is without selection -> cancel
			return false;
		}

		const allPossibleSelections = new Map<number, Range[]>();
		consoleObservableLogger.debug(`isSelectionWithinPlaceholders(): allPossibleSelections → ${allPossibleSelections}`);
		for (const snippet of this._snippets) {

			const possibleSelections = snippet.computePossibleSelections();
			consoleObservableLogger.debug(`isSelectionWithinPlaceholders(): possibleSelections → ${possibleSelections}`);

			// for the first snippet find the placeholder (and its ranges)
			// that contain at least one selection. for all remaining snippets
			// the same placeholder (and their ranges) must be used.
			if (allPossibleSelections.size === 0) {
				for (const [index, ranges] of possibleSelections) {
					ranges.sort(Range.compareRangesUsingStarts);
					for (const selection of selections) {
						if (ranges[0].containsRange(selection)) {
							allPossibleSelections.set(index, []);
							break;
						}
					}
				}
			}

			if (allPossibleSelections.size === 0) {
				// return false if we couldn't associate a selection to
				// this (the first) snippet
				return false;
			}

			// add selections from 'this' snippet so that we know all
			// selections for this placeholder
			allPossibleSelections.forEach((array, index) => {
				array.push(...possibleSelections.get(index)!);
			});
		}

		// sort selections (and later placeholder-ranges). then walk both
		// arrays and make sure the placeholder-ranges contain the corresponding
		// selection
		selections.sort(Range.compareRangesUsingStarts);

		for (const [index, ranges] of allPossibleSelections) {
			if (ranges.length !== selections.length) {
				allPossibleSelections.delete(index);
				continue;
			}

			ranges.sort(Range.compareRangesUsingStarts);

			for (let i = 0; i < ranges.length; i++) {
				if (!ranges[i].containsRange(selections[i])) {
					allPossibleSelections.delete(index);
					continue;
				}
			}
		}

		// from all possible selections we have deleted those
		// that don't match with the current selection. if we don't
		// have any left, we don't have a selection anymore
		return allPossibleSelections.size > 0;
	}

	public getEnclosingRange(): Range | undefined {
		let result: Range | undefined;
		for (const snippet of this._snippets) {
			const snippetRange = snippet.getEnclosingRange();
			if (!result) {
				result = snippetRange;
			} else {
				result = result.plusRange(snippetRange!);
			}
		}
		return result;
	}
}
