consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { n } from '../../../../../../../../base/browser/dom.js';
import { Disposable } from '../../../../../../../../base/common/lifecycle.js';
import { clamp } from '../../../../../../../../base/common/numbers.js';
import { IObservable, derived, constObservable, IReader, autorun, observableValue } from '../../../../../../../../base/common/observable.js';
import { IInstantiationService } from '../../../../../../../../platform/instantiation/common/instantiation.js';
import { ICodeEditor } from '../../../../../../../browser/editorBrowser.js';
import { EditorOption } from '../../../../../../../common/config/editorOptions.js';
import { ObservableCodeEditor, observableCodeEditor } from '../../../../../../../browser/observableCodeEditor.js';
import { EmbeddedCodeEditorWidget } from '../../../../../../../browser/widget/codeEditor/embeddedCodeEditorWidget.js';
import { IDimension } from '../../../../../../../common/core/2d/dimension.js';
import { Position } from '../../../../../../../common/core/position.js';
import { Range } from '../../../../../../../common/core/range.js';
import { LineRange } from '../../../../../../../common/core/ranges/lineRange.js';
import { OffsetRange } from '../../../../../../../common/core/ranges/offsetRange.js';
import { DetailedLineRangeMapping } from '../../../../../../../common/diff/rangeMapping.js';
import { IModelDeltaDecoration, ITextModel } from '../../../../../../../common/model.js';
import { ModelDecorationOptions } from '../../../../../../../common/model/textModel.js';
import { InlineCompletionContextKeys } from '../../../../controller/inlineCompletionContextKeys.js';
import { InlineEditsGutterIndicator, InlineEditsGutterIndicatorData, InlineSuggestionGutterMenuData, SimpleInlineSuggestModel } from '../../components/gutterIndicatorView.js';
import { InlineEditTabAction } from '../../inlineEditsViewInterface.js';
import { classNames, maxContentWidthInRange } from '../../utils/utils.js';
import { JumpToView } from '../jumpToView.js';
import { TextModelValueReference } from '../../../../model/textModelValueReference.js';

export interface ILongDistancePreviewProps {
	nextCursorPosition: Position | null; // assert: nextCursorPosition !== null  xor  diff.length > 0
	diff: DetailedLineRangeMapping[];
	model: SimpleInlineSuggestModel;
	inlineSuggestInfo: InlineSuggestionGutterMenuData;
	/**
	 * The URI of the file the edit targets.
	 * When undefined (or same as the editor's model URI), the edit targets the current file.
	 */
	target: TextModelValueReference;
}

/**
 * Widens the previewed range around `targetLineNumber` by `contextLineCount` lines on each side,
 * clamped to the model bounds. With `contextLineCount === 0` this returns just the target line.
 */
function expandLineRangeWithContext(targetLineNumber: number, contextLineCount: number, lineCount: number): LineRange {
	consoleObservableLogger.debug(`>>> Entering expandLineRangeWithContext(targetLineNumber=${targetLineNumber},contextLineCount=${contextLineCount},lineCount=${lineCount})`);
	const clampedTarget = Math.max(1, Math.min(lineCount, targetLineNumber));
	consoleObservableLogger.debug(`expandLineRangeWithContext(targetLineNumber=${targetLineNumber},contextLineCount=${contextLineCount},lineCount=${lineCount}): clampedTarget → ${clampedTarget}`);
	const startLineNumber = Math.max(1, clampedTarget - contextLineCount);
	consoleObservableLogger.debug(`expandLineRangeWithContext(targetLineNumber=${targetLineNumber},contextLineCount=${contextLineCount},lineCount=${lineCount}): startLineNumber → ${startLineNumber}`);
	const endLineNumberExclusive = Math.min(lineCount + 1, clampedTarget + contextLineCount + 1);
	consoleObservableLogger.debug(`expandLineRangeWithContext(targetLineNumber=${targetLineNumber},contextLineCount=${contextLineCount},lineCount=${lineCount}): endLineNumberExclusive → ${endLineNumberExclusive}`);
	return new LineRange(startLineNumber, endLineNumberExclusive);
}

export class LongDistancePreviewEditor extends Disposable {
	public readonly previewEditor;
	private readonly _previewEditorObs;

	private readonly _previewRef = n.ref<HTMLDivElement>();
	public readonly element = n.div({ class: 'preview', style: { /*pointerEvents: 'none'*/ }, ref: this._previewRef });

	private _parentEditorObs: ObservableCodeEditor;

	constructor(
		private readonly _previewTextModel: ITextModel,
		private readonly _properties: IObservable<ILongDistancePreviewProps | undefined>,
		private readonly _parentEditor: ICodeEditor,
		private readonly _tabAction: IObservable<InlineEditTabAction>,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
	) {
		super();

		this.previewEditor = this._register(this._createPreviewEditor());
		this._parentEditorObs = observableCodeEditor(this._parentEditor);

		this._register(autorun(reader => {
			const tm = this._state.read(reader)?.textModel || null;
			consoleObservableLogger.debug(`constructor(_previewTextModel=${_previewTextModel},_properties=${_properties},_parentEditor=${_parentEditor},_tabAction=${_tabAction},_instantiationService=${_instantiationService}): tm → ${tm}`);

			if (tm) {
				// Avoid transitions from tm -> null -> tm, where tm -> tm would be a no-op.
				this.previewEditor.setModel(tm.dangerouslyGetUnderlyingModel());
			}
		}));

		this._previewEditorObs = observableCodeEditor(this.previewEditor);
		this._register(this._previewEditorObs.setDecorations(derived(reader => {
			const state = this._state.read(reader);
			const decorations = this._editorDecorations.read(reader);
			return (state?.mode === 'original' ? decorations?.originalDecorations : decorations?.modifiedDecorations) ?? [];
		})));

		const showJumpToDecoration = false;

		if (showJumpToDecoration) {
			this._register(this._instantiationService.createInstance(JumpToView, this._previewEditorObs, { style: 'cursor' }, derived(reader => {
				const p = this._properties.read(reader);
				if (!p || !p.nextCursorPosition) {
					return undefined;
				}
				return {
					jumpToPosition: p.nextCursorPosition,

				};
			})));
		}

		// Mirror the cursor position. Allows the gutter arrow to point in the correct direction.
		this._register(autorun((reader) => {
			if (!this._properties.read(reader)) {
				return;
			}
			const cursorPosition = this._parentEditorObs.cursorPosition.read(reader);
			if (cursorPosition) {
				this.previewEditor.setPosition(this._previewTextModel.validatePosition(cursorPosition), 'longDistanceHintPreview');
			}
		}));

		this._register(autorun(reader => {
			const state = this._state.read(reader);
			if (!state) {
				return;
			}
			// Ensure there is enough space to the left of the line number for the gutter indicator to fits.
			const lineNumberDigets = (state.visibleLineRange.endLineNumberExclusive - 1).toString().length;
			this.previewEditor.updateOptions({ lineNumbersMinChars: lineNumberDigets + 1 });
		}));

		this._register(this._instantiationService.createInstance(
			InlineEditsGutterIndicator,
			this._previewEditorObs,
			derived(reader => {
				const state = this._state.read(reader);
				if (!state) { return undefined; }
				const props = this._properties.read(reader);
				if (!props) { return undefined; }
				return new InlineEditsGutterIndicatorData(
					props.inlineSuggestInfo,
					LineRange.ofLength(state.targetLineNumber, 1),
					props.model,
					undefined,
				);
			}),
			this._tabAction,
			constObservable(0),
			constObservable(false),
			observableValue(this, false),
		));

		this.updatePreviewEditorEffect.recomputeInitiallyAndOnChange(this._store);
	}

	private readonly _state = derived<{
		mode: 'original' | 'modified';
		targetLineNumber: number;
		visibleLineRange: LineRange;
		textModel: TextModelValueReference | undefined;
		diff: DetailedLineRangeMapping[];
	} | undefined>(this, reader => {
		const props = this._properties.read(reader);
		if (!props) {
			return undefined;
		}

		let mode: 'original' | 'modified';
		let targetLineNumber: number;

		if (props.nextCursorPosition !== null) {
			mode = 'original';
			targetLineNumber = props.nextCursorPosition.lineNumber;
		} else {
			if (props.diff[0].innerChanges?.every(c => c.modifiedRange.isEmpty())) {
				mode = 'original';
				targetLineNumber = props.diff[0].original.startLineNumber;
			} else {
				mode = 'modified';
				targetLineNumber = props.diff[0].modified.startLineNumber;
			}
		}

		const textModel = mode === 'modified'
			? TextModelValueReference.snapshot(this._previewTextModel)
			: props.target;

		// Optionally widen the previewed range with surrounding context lines (e.g. when the target line is empty).
		const contextLineCount = this._parentEditorObs.getOption(EditorOption.inlineSuggest).read(reader).edits.longDistanceHintContextLineCount;
		const displayModel = mode === 'modified' ? this._previewTextModel : props.target.dangerouslyGetUnderlyingModel();
		const visibleLineRange = expandLineRangeWithContext(targetLineNumber, contextLineCount, displayModel.getLineCount());

		return {
			mode,
			targetLineNumber,
			visibleLineRange,
			textModel,
			diff: props.diff,
		};
	});

	private _createPreviewEditor() {
		consoleObservableLogger.debug('>>> Entering _createPreviewEditor()');
		consoleObservableLogger.debug('<<< Exiting _createPreviewEditor()');
		return this._instantiationService.createInstance(
			EmbeddedCodeEditorWidget,
			this._previewRef.element,
			{
				glyphMargin: false,
				lineNumbers: 'on',
				minimap: { enabled: false },
				guides: {
					indentation: false,
					bracketPairs: false,
					bracketPairsHorizontal: false,
					highlightActiveIndentation: false,
				},
				editContext: false, // is a bit faster
				rulers: [],
				padding: { top: 0, bottom: 0 },
				//folding: false,
				selectOnLineNumbers: false,
				selectionHighlight: false,
				columnSelection: false,
				overviewRulerBorder: false,
				overviewRulerLanes: 0,
				//lineDecorationsWidth: 0,
				//lineNumbersMinChars: 0,
				revealHorizontalRightPadding: 0,
				bracketPairColorization: { enabled: true, independentColorPoolPerBracketType: false },
				scrollBeyondLastLine: false,
				scrollbar: {
					vertical: 'hidden',
					horizontal: 'hidden',
					handleMouseWheel: false,
				},
				readOnly: true,
				wordWrap: 'off',
				wordWrapOverride1: 'off',
				wordWrapOverride2: 'off',
			},
			{
				contextKeyValues: {
					[InlineCompletionContextKeys.inInlineEditsPreviewEditor.key]: true,
				},
				contributions: [],
			},
			this._parentEditor
		);
	}

	public readonly updatePreviewEditorEffect = derived(this, reader => {
		// this._widgetContent.readEffect(reader);
		this._previewEditorObs.model.read(reader); // update when the model is set

		const range = this._state.read(reader)?.visibleLineRange;
		if (!range) {
			return;
		}
		const hiddenAreas: Range[] = [];
		if (range.startLineNumber > 1) {
			hiddenAreas.push(new Range(1, 1, range.startLineNumber - 1, 1));
		}
		if (range.endLineNumberExclusive < this._previewTextModel.getLineCount() + 1) {
			hiddenAreas.push(new Range(range.endLineNumberExclusive, 1, this._previewTextModel.getLineCount() + 1, 1));
		}
		this.previewEditor.setHiddenAreas(hiddenAreas, undefined, true);
	});

	public readonly horizontalContentRangeInPreviewEditorToShow = derived(this, reader => {
		return this._getHorizontalContentRangeInPreviewEditorToShow(this.previewEditor, reader);
	});

	public readonly contentHeight = derived(this, (reader) => {
		const viewState = this._state.read(reader);
		if (!viewState) {
			return constObservable(null);
		}

		return this._previewEditorObs.observeLineHeightsForLineRange(viewState.visibleLineRange)
			.map(heights => heights.reduce((sum, height) => sum + height, 0));
	}).flatten();

	private _getHorizontalContentRangeInPreviewEditorToShow(editor: ICodeEditor, reader: IReader) {
		consoleObservableLogger.debug(`>>> Entering _getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader})`);
		const state = this._state.read(reader);
		if (!state) { return undefined; }

		const diff = state.diff;
		const jumpToPos = this._properties.read(reader)?.nextCursorPosition;
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): jumpToPos → ${jumpToPos}`);

		const visibleRange = state.visibleLineRange;
		const l = this._previewEditorObs.layoutInfo.read(reader);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): l → ${l}`);
		const trueContentWidth = maxContentWidthInRange(this._previewEditorObs, visibleRange, reader);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): trueContentWidth → ${trueContentWidth}`);

		let firstCharacterChange: Range;
		if (jumpToPos) {
			firstCharacterChange = Range.fromPositions(jumpToPos);
		} else if (diff[0].innerChanges) {
			firstCharacterChange = state.mode === 'modified' ? diff[0].innerChanges[0].modifiedRange : diff[0].innerChanges[0].originalRange;
		} else {
			return undefined;
		}


		// find the horizontal range we want to show.
		const preferredRange = growUntilVariableBoundaries(editor.getModel()!, firstCharacterChange, 5);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): preferredRange → ${preferredRange}`);
		const leftOffset = this._previewEditorObs.getLeftOfPosition(preferredRange.getStartPosition(), reader);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): leftOffset → ${leftOffset}`);
		const rightOffset = this._previewEditorObs.getLeftOfPosition(preferredRange.getEndPosition(), reader);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): rightOffset → ${rightOffset}`);

		const left = clamp(leftOffset, 0, trueContentWidth);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): left → ${left}`);
		const right = clamp(rightOffset, left, trueContentWidth);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): right → ${right}`);

		const indentCol = editor.getModel()!.getLineFirstNonWhitespaceColumn(preferredRange.startLineNumber);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): indentCol → ${indentCol}`);
		const indentationEnd = this._previewEditorObs.getLeftOfPosition(new Position(preferredRange.startLineNumber, indentCol), reader);
		consoleObservableLogger.debug(`_getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader}): indentationEnd → ${indentationEnd}`);

		const preferredRangeToReveal = new OffsetRange(left, right);

		consoleObservableLogger.debug(`<<< Exiting _getHorizontalContentRangeInPreviewEditorToShow(editor=${editor},reader=${reader})`);
		return {
			indentationEnd,
			preferredRangeToReveal,
			maxEditorWidth: trueContentWidth + l.contentLeft,
			contentWidth: trueContentWidth,
			nonContentWidth: l.contentLeft, // Width of area that is not content
		};
	}

	public layout(dimension: IDimension, desiredPreviewEditorScrollLeft: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension},desiredPreviewEditorScrollLeft=${desiredPreviewEditorScrollLeft})`);
		this.previewEditor.layout(dimension);
		this._previewEditorObs.editor.setScrollLeft(desiredPreviewEditorScrollLeft);
		consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension},desiredPreviewEditorScrollLeft=${desiredPreviewEditorScrollLeft})`);
	}

	private readonly _editorDecorations = derived(this, reader => {
		const state = this._state.read(reader);
		if (!state) { return undefined; }

		const diff = {
			mode: 'insertionInline' as const,
			diff: state.diff,
		};
		const originalDecorations: IModelDeltaDecoration[] = [];
		const modifiedDecorations: IModelDeltaDecoration[] = [];

		const diffWholeLineDeleteDecoration = ModelDecorationOptions.register({
			className: 'inlineCompletions-char-delete',
			description: 'char-delete',
			isWholeLine: false,
			zIndex: 1, // be on top of diff background decoration
		});

		const diffWholeLineAddDecoration = ModelDecorationOptions.register({
			className: 'inlineCompletions-char-insert',
			description: 'char-insert',
			isWholeLine: true,
		});

		const diffAddDecoration = ModelDecorationOptions.register({
			className: 'inlineCompletions-char-insert',
			description: 'char-insert',
			shouldFillLineOnLineBreak: true,
		});

		const hideEmptyInnerDecorations = true; // diff.mode === 'lineReplacement';
		for (const m of diff.diff) {
			if (m.modified.isEmpty || m.original.isEmpty) {
				if (!m.original.isEmpty) {
					originalDecorations.push({ range: m.original.toInclusiveRange()!, options: diffWholeLineDeleteDecoration });
				}
				if (!m.modified.isEmpty) {
					modifiedDecorations.push({ range: m.modified.toInclusiveRange()!, options: diffWholeLineAddDecoration });
				}
			} else {
				for (const i of m.innerChanges || []) {
					// Don't show empty markers outside the line range
					if (m.original.contains(i.originalRange.startLineNumber) && !(hideEmptyInnerDecorations && i.originalRange.isEmpty())) {
						originalDecorations.push({
							range: i.originalRange,
							options: {
								description: 'char-delete',
								shouldFillLineOnLineBreak: false,
								className: classNames(
									'inlineCompletions-char-delete',
									// i.originalRange.isSingleLine() && diff.mode === 'insertionInline' && 'single-line-inline',
									i.originalRange.isEmpty() && 'empty',
								),
								zIndex: 1
							}
						});
					}
					if (m.modified.contains(i.modifiedRange.startLineNumber)) {
						modifiedDecorations.push({
							range: i.modifiedRange,
							options: diffAddDecoration
						});
					}
				}
			}
		}

		return { originalDecorations, modifiedDecorations };
	});
}

/*
 * Grows the range on each ends until it includes a none-variable-name character
 * or the next character would be a whitespace character
 * or the maxGrow limit is reached
 */
function growUntilVariableBoundaries(textModel: ITextModel, range: Range, maxGrow: number): Range {
	consoleObservableLogger.debug(`>>> Entering growUntilVariableBoundaries(textModel=${textModel},range=${range},maxGrow=${maxGrow})`);
	const startPosition = range.getStartPosition();
	consoleObservableLogger.debug(`growUntilVariableBoundaries(textModel=${textModel},range=${range},maxGrow=${maxGrow}): startPosition → ${startPosition}`);
	const endPosition = range.getEndPosition();
	consoleObservableLogger.debug(`growUntilVariableBoundaries(textModel=${textModel},range=${range},maxGrow=${maxGrow}): endPosition → ${endPosition}`);
	const line = textModel.getLineContent(startPosition.lineNumber);

	consoleObservableLogger.debug(`growUntilVariableBoundaries(textModel=${textModel},range=${range},maxGrow=${maxGrow}): line → ${line}`);
	function isVariableNameCharacter(col: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isVariableNameCharacter(col=${col})`);
		const char = line.charAt(col - 1);
		consoleObservableLogger.debug(`isVariableNameCharacter(col=${col}): char → ${char}`);
		return (/[a-zA-Z0-9_]/).test(char);
	}

	function isWhitespace(col: number): boolean {
		consoleObservableLogger.debug(`>>> Entering isWhitespace(col=${col})`);
		const char = line.charAt(col - 1);
		consoleObservableLogger.debug(`isWhitespace(col=${col}): char → ${char}`);
		return char === ' ' || char === '\t';
	}

	let startColumn = startPosition.column;
	while (startColumn > 1 && isVariableNameCharacter(startColumn) && !isWhitespace(startColumn - 1) && startPosition.column - startColumn < maxGrow) {
		startColumn--;
	}

	let endColumn = endPosition.column - 1;
	while (endColumn <= line.length && isVariableNameCharacter(endColumn) && !isWhitespace(endColumn + 1) && endColumn - endPosition.column < maxGrow) {
		endColumn++;
	}

	consoleObservableLogger.debug(`<<< Exiting growUntilVariableBoundaries(textModel=${textModel},range=${range},maxGrow=${maxGrow})`);
	return new Range(startPosition.lineNumber, startColumn, endPosition.lineNumber, endColumn + 1);
}
