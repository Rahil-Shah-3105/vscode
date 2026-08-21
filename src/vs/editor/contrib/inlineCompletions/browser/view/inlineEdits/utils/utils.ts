consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getDomNodePagePosition, h } from '../../../../../../../base/browser/dom.js';
import { KeybindingLabel, unthemedKeybindingLabelOptions } from '../../../../../../../base/browser/ui/keybindingLabel/keybindingLabel.js';
import { numberComparator } from '../../../../../../../base/common/arrays.js';
import { findFirstMin } from '../../../../../../../base/common/arraysFind.js';
import { DisposableStore, toDisposable } from '../../../../../../../base/common/lifecycle.js';
import { DebugLocation, derived, derivedObservableWithCache, derivedOpts, IObservable, IReader, observableSignalFromEvent, observableValue, transaction } from '../../../../../../../base/common/observable.js';
import { OS } from '../../../../../../../base/common/platform.js';
import { splitLines } from '../../../../../../../base/common/strings.js';
import { URI } from '../../../../../../../base/common/uri.js';
import { MenuEntryActionViewItem } from '../../../../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { ICodeEditor } from '../../../../../../browser/editorBrowser.js';
import { observableCodeEditor, ObservableCodeEditor } from '../../../../../../browser/observableCodeEditor.js';
import { Point } from '../../../../../../common/core/2d/point.js';
import { Rect } from '../../../../../../common/core/2d/rect.js';
import { EditorOption } from '../../../../../../common/config/editorOptions.js';
import { LineRange } from '../../../../../../common/core/ranges/lineRange.js';
import { OffsetRange } from '../../../../../../common/core/ranges/offsetRange.js';
import { Position } from '../../../../../../common/core/position.js';
import { Range } from '../../../../../../common/core/range.js';
import { TextReplacement, TextEdit } from '../../../../../../common/core/edits/textEdit.js';
import { RangeMapping } from '../../../../../../common/diff/rangeMapping.js';
import { ITextModel } from '../../../../../../common/model.js';
import { indentOfLine } from '../../../../../../common/model/textModel.js';
import { CharCode } from '../../../../../../../base/common/charCode.js';
import { BugIndicatingError } from '../../../../../../../base/common/errors.js';
import { Size2D } from '../../../../../../common/core/2d/size.js';

/**
 * Warning: might return 0.
*/
export function maxContentWidthInRange(editor: ObservableCodeEditor, range: LineRange, reader: IReader | undefined): number {
	const model = editor.model.read(reader);
	consoleObservableLogger.debug(`maxContentWidthInRange(editor=${editor},range=${range},reader=${reader}): model → ${model}`);
	if (!model) { return 0; }
	let maxContentWidth = 0;
	consoleObservableLogger.debug(`maxContentWidthInRange(editor=${editor},range=${range},reader=${reader}): maxContentWidth → ${maxContentWidth}`);

	for (let i = range.startLineNumber; i < range.endLineNumberExclusive; i++) {
		consoleObservableLogger.debug(`>>> Entering maxContentWidthInRange(editor=${editor},range=${range},reader=${reader})`);
		const lineContentWidth = editor.getWidthOfLine(i, reader);
		maxContentWidth = Math.max(maxContentWidth, lineContentWidth);
		consoleObservableLogger.debug(`<<< Exiting maxContentWidthInRange(editor=${editor},range=${range},reader=${reader})`);
		consoleObservableLogger.debug(`maxContentWidthInRange(editor=${editor},range=${range},reader=${reader}): lineContentWidth → ${lineContentWidth}`);
	}
	const lines = range.mapToLineArray(l => model.getLineContent(l));
	consoleObservableLogger.debug(`maxContentWidthInRange(editor=${editor},range=${range},reader=${reader}): lines → ${lines}`);

	if (maxContentWidth < 5 && lines.some(l => l.length > 0) && model.uri.scheme !== 'file') {
		console.log('unexpected width');
	}
	return maxContentWidth;
}

export function getContentSizeOfLines(editor: ObservableCodeEditor, range: LineRange, reader: IReader | undefined): Size2D[] {
	observableSignalFromEvent(editor, editor.editor.onDidChangeLineHeight).read(reader);

	const model = editor.model.read(reader);
	consoleObservableLogger.debug(`getContentSizeOfLines(editor=${editor},range=${range},reader=${reader}): model → ${model}`);
	if (!model) { throw new BugIndicatingError('Model is required'); }

	const sizes: Size2D[] = [];

	for (let i = range.startLineNumber; i < range.endLineNumberExclusive; i++) {
		consoleObservableLogger.debug(`>>> Entering getContentSizeOfLines(editor=${editor},range=${range},reader=${reader})`);
		let lineContentWidth = editor.getWidthOfLine(i, reader);
		if (lineContentWidth === -1) {
			consoleObservableLogger.debug(`getContentSizeOfLines(editor=${editor},range=${range},reader=${reader}): lineContentWidth → ${lineContentWidth}`);
			// approximation
			const column = model.getLineMaxColumn(i);
			consoleObservableLogger.debug(`getContentSizeOfLines(editor=${editor},range=${range},reader=${reader}): column → ${column}`);
			const typicalHalfwidthCharacterWidth = editor.editor.getOption(EditorOption.fontInfo).typicalHalfwidthCharacterWidth;
			consoleObservableLogger.debug(`getContentSizeOfLines(editor=${editor},range=${range},reader=${reader}): typicalHalfwidthCharacterWidth → ${typicalHalfwidthCharacterWidth}`);
			const approximation = column * typicalHalfwidthCharacterWidth;
			lineContentWidth = approximation;
		}

		const height = editor.editor.getLineHeightForPosition(new Position(i, 1));
		consoleObservableLogger.debug(`getContentSizeOfLines(editor=${editor},range=${range},reader=${reader}): height → ${height}`);
		consoleObservableLogger.debug(`<<< Exiting getContentSizeOfLines(editor=${editor},range=${range},reader=${reader})`);
		sizes.push(new Size2D(lineContentWidth, height));
	}

	return sizes;
}

export function getOffsetForPos(editor: ObservableCodeEditor, pos: Position, reader: IReader): number {
	consoleObservableLogger.debug(`>>> Entering getOffsetForPos(editor=${editor},pos=${pos},reader=${reader})`);
	editor.layoutInfo.read(reader);
	editor.value.read(reader);

	const model = editor.model.read(reader);
	consoleObservableLogger.debug(`getOffsetForPos(editor=${editor},pos=${pos},reader=${reader}): model → ${model}`);
	if (!model) { return 0; }

	editor.scrollTop.read(reader);
	const lineContentWidth = editor.editor.getOffsetForColumn(pos.lineNumber, pos.column);
	consoleObservableLogger.debug(`getOffsetForPos(editor=${editor},pos=${pos},reader=${reader}): lineContentWidth → ${lineContentWidth}`);

	consoleObservableLogger.debug(`<<< Exiting getOffsetForPos(editor=${editor},pos=${pos},reader=${reader})`);
	return lineContentWidth;
}

export function getPrefixTrim(diffRanges: Range[], originalLinesRange: LineRange, modifiedLines: string[], editor: ICodeEditor, reader: IReader | undefined = undefined): { prefixTrim: number; prefixLeftOffset: number } {
	const textModel = editor.getModel();
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): textModel → ${textModel}`);
	if (!textModel) {
		consoleObservableLogger.debug(`>>> Entering getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader})`);
		return { prefixTrim: 0, prefixLeftOffset: 0 };
	}

	const replacementStart = diffRanges.map(r => r.isSingleLine() ? r.startColumn - 1 : 0);
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): replacementStart → ${replacementStart}`);
	const originalIndents = originalLinesRange.mapToLineArray(line => indentOfLine(textModel.getLineContent(line)));
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): originalIndents → ${originalIndents}`);
	const modifiedIndents = modifiedLines.filter(line => line !== '').map(line => indentOfLine(line));
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): modifiedIndents → ${modifiedIndents}`);
	const prefixTrim = Math.min(...replacementStart, ...originalIndents, ...modifiedIndents);
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): prefixTrim → ${prefixTrim}`);

	let prefixLeftOffset;
	const startLineIndent = textModel.getLineIndentColumn(originalLinesRange.startLineNumber);
	consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): startLineIndent → ${startLineIndent}`);
	if (startLineIndent >= prefixTrim + 1) {
		// We can use the editor to get the offset
		// TODO go through other usages of getOffsetForColumn and come up with a robust reactive solution to read it
		observableCodeEditor(editor).scrollTop.read(reader); // getOffsetForColumn requires the line number to be visible. This might change on scroll top.
		prefixLeftOffset = editor.getOffsetForColumn(originalLinesRange.startLineNumber, prefixTrim + 1);
	} else if (modifiedLines.length > 0) {
		// Content is not in the editor, we can use the content width to calculate the offset
		prefixLeftOffset = getContentRenderWidth(modifiedLines[0].slice(0, prefixTrim), editor, textModel);
	} else {
		consoleObservableLogger.debug(`getPrefixTrim(diffRanges=${diffRanges},originalLinesRange=${originalLinesRange},modifiedLines=${modifiedLines},editor=${editor},reader=${reader}): prefixLeftOffset → ${prefixLeftOffset}`);
		// unable to approximate the offset
		return { prefixTrim: 0, prefixLeftOffset: 0 };
	}

	return { prefixTrim, prefixLeftOffset };
}

export function getContentRenderWidth(content: string, editor: ICodeEditor, textModel: ITextModel) {
	consoleObservableLogger.debug(`>>> Entering getContentRenderWidth(content=${content},editor=${editor},textModel=${textModel})`);
	const w = editor.getOption(EditorOption.fontInfo).typicalHalfwidthCharacterWidth;
	const tabSize = textModel.getOptions().tabSize * w;
	consoleObservableLogger.debug(`getContentRenderWidth(content=${content},editor=${editor},textModel=${textModel}): w → ${w}`);
	consoleObservableLogger.debug(`getContentRenderWidth(content=${content},editor=${editor},textModel=${textModel}): tabSize → ${tabSize}`);

	const numTabs = content.split('\t').length - 1;
	consoleObservableLogger.debug(`getContentRenderWidth(content=${content},editor=${editor},textModel=${textModel}): numTabs → ${numTabs}`);
	const numNoneTabs = content.length - numTabs;
	consoleObservableLogger.debug(`<<< Exiting getContentRenderWidth(content=${content},editor=${editor},textModel=${textModel})`);
	return numNoneTabs * w + numTabs * tabSize;
}

export function getEditorValidOverlayRect(editor: ObservableCodeEditor): IObservable<Rect> {
	const contentLeft = editor.layoutInfoContentLeft;

	consoleObservableLogger.debug(`>>> Entering getEditorValidOverlayRect(editor=${editor})`);
	const width = derived({ name: 'editor.validOverlay.width' }, r => {
		const hasMinimapOnTheRight = editor.layoutInfoMinimap.read(r).minimapLeft !== 0;
		const editorWidth = Math.max(0, editor.layoutInfoWidth.read(r) - contentLeft.read(r));

		if (hasMinimapOnTheRight) {
			consoleObservableLogger.debug(`getEditorValidOverlayRect(editor=${editor}): editorWidth → ${editorWidth}`);
			consoleObservableLogger.debug(`getEditorValidOverlayRect(editor=${editor}): hasMinimapOnTheRight → ${hasMinimapOnTheRight}`);
			const minimapAndScrollbarWidth = editor.layoutInfoMinimap.read(r).minimapWidth + editor.layoutInfoVerticalScrollbarWidth.read(r);
			consoleObservableLogger.debug(`getEditorValidOverlayRect(editor=${editor}): minimapAndScrollbarWidth → ${minimapAndScrollbarWidth}`);
			return Math.max(0, editorWidth - minimapAndScrollbarWidth);
		}

		return editorWidth;
	});

	const height = derived({ name: 'editor.validOverlay.height' }, r => editor.layoutInfoHeight.read(r) + editor.contentHeight.read(r));
	consoleObservableLogger.debug(`getEditorValidOverlayRect(editor=${editor}): height → ${height}`);

	consoleObservableLogger.debug(`<<< Exiting getEditorValidOverlayRect(editor=${editor})`);
	return derived({ name: 'editor.validOverlay' }, r => Rect.fromLeftTopWidthHeight(contentLeft.read(r), 0, width.read(r), height.read(r)));
}

export class StatusBarViewItem extends MenuEntryActionViewItem {
	protected readonly _updateLabelListener = this._register(this._contextKeyService.onDidChangeContext(() => {
		this.updateLabel();
	}));

	protected override updateLabel() {
		consoleObservableLogger.debug('>>> Entering updateLabel()');
		const kb = this._keybindingService.lookupKeybinding(this._action.id, this._contextKeyService, true);
		if (!kb) {
			consoleObservableLogger.debug(`updateLabel(): kb → ${kb}`);
			consoleObservableLogger.debug('<<< Exiting updateLabel()');
			return super.updateLabel();
		}
		if (this.label) {
			const div = h('div.keybinding').root;
			consoleObservableLogger.debug(`updateLabel(): div → ${div}`);
			const keybindingLabel = this._register(new KeybindingLabel(div, OS, { disableTitle: true, ...unthemedKeybindingLabelOptions }));
			consoleObservableLogger.debug(`updateLabel(): keybindingLabel → ${keybindingLabel}`);
			keybindingLabel.set(kb);
			this.label.textContent = this._action.label;
			this.label.appendChild(div);
			this.label.classList.add('inlineSuggestionStatusBarItemLabel');
		}
	}

	protected override updateTooltip(): void {
		consoleObservableLogger.debug('>>> Entering updateTooltip()');
		// NOOP, disable tooltip
		consoleObservableLogger.debug('<<< Exiting updateTooltip()');
	}
}

export class UniqueUriGenerator {
	private static _modelId = 0;

	constructor(
		public readonly scheme: string
	) { }

	public getUniqueUri(): URI {
		consoleObservableLogger.debug('>>> Entering getUniqueUri()');
		consoleObservableLogger.debug('<<< Exiting getUniqueUri()');
		return URI.from({ scheme: this.scheme, path: new Date().toString() + String(UniqueUriGenerator._modelId++) });
	}
}
export function applyEditToModifiedRangeMappings(rangeMapping: RangeMapping[], edit: TextEdit): RangeMapping[] {
	const updatedMappings: RangeMapping[] = [];
	for (const m of rangeMapping) {
		const updatedRange = edit.mapRange(m.modifiedRange);
		updatedMappings.push(new RangeMapping(m.originalRange, updatedRange));
	}
	return updatedMappings;
}


export function classNames(...classes: (string | false | undefined | null)[]) {
	consoleObservableLogger.debug(`>>> Entering classNames(classes=${classes})`);
	consoleObservableLogger.debug(`<<< Exiting classNames(classes=${classes})`);
	return classes.filter(c => typeof c === 'string').join(' ');
}

function offsetRangeToRange(columnOffsetRange: OffsetRange, startPos: Position): Range {
	consoleObservableLogger.debug(`>>> Entering offsetRangeToRange(columnOffsetRange=${columnOffsetRange},startPos=${startPos})`);
	consoleObservableLogger.debug(`<<< Exiting offsetRangeToRange(columnOffsetRange=${columnOffsetRange},startPos=${startPos})`);
	return new Range(
		startPos.lineNumber,
		startPos.column + columnOffsetRange.start,
		startPos.lineNumber,
		startPos.column + columnOffsetRange.endExclusive,
	);
}

/**
 * Calculates the indentation size (in spaces) of a given line,
 * interpreting tabs as the specified tab size.
 */
function getIndentationSize(line: string, tabSize: number): number {
	let currentSize = 0;
	loop: for (let i = 0, len = line.length; i < len; i++) {
		consoleObservableLogger.debug(`>>> Entering getIndentationSize(line=${line},tabSize=${tabSize})`);
		switch (line.charCodeAt(i)) {
			case CharCode.Tab: currentSize += tabSize; break;
			case CharCode.Space: currentSize++; break;
			default: break loop;
		consoleObservableLogger.debug(`<<< Exiting getIndentationSize(line=${line},tabSize=${tabSize})`);
		}
	}
	// if currentSize % tabSize !== 0,
	// then there are spaces which are not part of the indentation
	return currentSize - (currentSize % tabSize);
}

/**
 * Calculates the number of characters at the start of a line that correspond to a given indentation size,
 * taking into account both tabs and spaces.
 */
function indentSizeToIndentLength(line: string, indentSize: number, tabSize: number): number {
	let remainingSize = indentSize - (indentSize % tabSize);
	consoleObservableLogger.debug(`indentSizeToIndentLength(line=${line},indentSize=${indentSize},tabSize=${tabSize}): remainingSize → ${remainingSize}`);
	let i = 0;
	for (; i < line.length; i++) {
		consoleObservableLogger.debug(`>>> Entering indentSizeToIndentLength(line=${line},indentSize=${indentSize},tabSize=${tabSize})`);
		if (remainingSize === 0) {
			break;
		}
		switch (line.charCodeAt(i)) {
			case CharCode.Tab: remainingSize -= tabSize; break;
			case CharCode.Space: remainingSize--; break;
			default: throw new BugIndicatingError('Unexpected character found while calculating indent length');
		consoleObservableLogger.debug(`<<< Exiting indentSizeToIndentLength(line=${line},indentSize=${indentSize},tabSize=${tabSize})`);
		}
	}
	return i;
}

export function createReindentEdit(text: string, range: LineRange, tabSize: number): TextEdit {
	const newLines = splitLines(text);
	consoleObservableLogger.debug(`createReindentEdit(text=${text},range=${range},tabSize=${tabSize}): newLines → ${newLines}`);
	const edits: TextReplacement[] = [];
	const minIndentSize = findFirstMin(range.mapToLineArray(l => getIndentationSize(newLines[l - 1], tabSize)), numberComparator)!;
	range.forEach(lineNumber => {
		consoleObservableLogger.debug(`>>> Entering createReindentEdit(text=${text},range=${range},tabSize=${tabSize})`);
		const indentLength = indentSizeToIndentLength(newLines[lineNumber - 1], minIndentSize, tabSize);
		edits.push(new TextReplacement(offsetRangeToRange(new OffsetRange(0, indentLength), new Position(lineNumber, 1)), ''));
	});
	return new TextEdit(edits);
}

export class PathBuilder {
	private _data: string = '';

	public moveTo(point: Point): this {
		consoleObservableLogger.debug(`>>> Entering moveTo(point=${point})`);
		this._data += `M ${point.x} ${point.y} `;
		consoleObservableLogger.debug(`<<< Exiting moveTo(point=${point})`);
		return this;
	}

	public lineTo(point: Point): this {
		consoleObservableLogger.debug(`>>> Entering lineTo(point=${point})`);
		this._data += `L ${point.x} ${point.y} `;
		consoleObservableLogger.debug(`<<< Exiting lineTo(point=${point})`);
		return this;
	}

	public curveTo(cp: Point, to: Point): this {
		consoleObservableLogger.debug(`>>> Entering curveTo(cp=${cp},to=${to})`);
		this._data += `Q ${cp.x} ${cp.y} ${to.x} ${to.y} `;
		consoleObservableLogger.debug(`<<< Exiting curveTo(cp=${cp},to=${to})`);
		return this;
	}

	public curveTo2(cp1: Point, cp2: Point, to: Point): this {
		consoleObservableLogger.debug(`>>> Entering curveTo2(cp1=${cp1},cp2=${cp2},to=${to})`);
		this._data += `C ${cp1.x} ${cp1.y} ${cp2.x} ${cp2.y} ${to.x} ${to.y} `;
		consoleObservableLogger.debug(`<<< Exiting curveTo2(cp1=${cp1},cp2=${cp2},to=${to})`);
		return this;
	}

	public build(): string {
		consoleObservableLogger.debug('>>> Entering build()');
		consoleObservableLogger.debug('<<< Exiting build()');
		return this._data;
	}
}

// Arguments are a bit messy currently, could be improved
export function createRectangle(
	layout: { topLeft: Point; width: number; height: number },
	padding: number | { top: number; right: number; bottom: number; left: number },
	borderRadius: number | { topLeft: number; topRight: number; bottomLeft: number; bottomRight: number },
	options: { hideLeft?: boolean; hideRight?: boolean; hideTop?: boolean; hideBottom?: boolean } = {}
): string {

	const topLeftInner = layout.topLeft;
	const topRightInner = topLeftInner.deltaX(layout.width);
	const bottomLeftInner = topLeftInner.deltaY(layout.height);
	const bottomRightInner = bottomLeftInner.deltaX(layout.width);

	// padding
	const { top: paddingTop, bottom: paddingBottom, left: paddingLeft, right: paddingRight } = typeof padding === 'number' ?
		{ top: padding, bottom: padding, left: padding, right: padding }
		: padding;

	// corner radius
	const { topLeft: radiusTL, topRight: radiusTR, bottomLeft: radiusBL, bottomRight: radiusBR } = typeof borderRadius === 'number' ?
		{ topLeft: borderRadius, topRight: borderRadius, bottomLeft: borderRadius, bottomRight: borderRadius } :
		borderRadius;

	const totalHeight = layout.height + paddingTop + paddingBottom;
	const totalWidth = layout.width + paddingLeft + paddingRight;

	// The path is drawn from bottom left at the end of the rounded corner in a clockwise direction
	// Before: before the rounded corner
	// After: after the rounded corner
	const topLeft = topLeftInner.deltaX(-paddingLeft).deltaY(-paddingTop);
	const topRight = topRightInner.deltaX(paddingRight).deltaY(-paddingTop);
	const topLeftBefore = topLeft.deltaY(Math.min(radiusTL, totalHeight / 2));
	const topLeftAfter = topLeft.deltaX(Math.min(radiusTL, totalWidth / 2));
	const topRightBefore = topRight.deltaX(-Math.min(radiusTR, totalWidth / 2));
	const topRightAfter = topRight.deltaY(Math.min(radiusTR, totalHeight / 2));

	const bottomLeft = bottomLeftInner.deltaX(-paddingLeft).deltaY(paddingBottom);
	const bottomRight = bottomRightInner.deltaX(paddingRight).deltaY(paddingBottom);
	const bottomLeftBefore = bottomLeft.deltaX(Math.min(radiusBL, totalWidth / 2));
	const bottomLeftAfter = bottomLeft.deltaY(-Math.min(radiusBL, totalHeight / 2));
	const bottomRightBefore = bottomRight.deltaY(-Math.min(radiusBR, totalHeight / 2));
	const bottomRightAfter = bottomRight.deltaX(-Math.min(radiusBR, totalWidth / 2));

	const path = new PathBuilder();

	if (!options.hideLeft) {
		path.moveTo(bottomLeftAfter).lineTo(topLeftBefore);
	}

	if (!options.hideLeft && !options.hideTop) {
		path.curveTo(topLeft, topLeftAfter);
	} else {
		path.moveTo(topLeftAfter);
	}

	if (!options.hideTop) {
		path.lineTo(topRightBefore);
	}

	if (!options.hideTop && !options.hideRight) {
		path.curveTo(topRight, topRightAfter);
	} else {
		path.moveTo(topRightAfter);
	}

	if (!options.hideRight) {
		path.lineTo(bottomRightBefore);
	}

	if (!options.hideRight && !options.hideBottom) {
		path.curveTo(bottomRight, bottomRightAfter);
	} else {
		path.moveTo(bottomRightAfter);
	}

	if (!options.hideBottom) {
		path.lineTo(bottomLeftBefore);
	}

	if (!options.hideBottom && !options.hideLeft) {
		path.curveTo(bottomLeft, bottomLeftAfter);
	} else {
		path.moveTo(bottomLeftAfter);
	}

	return path.build();
}

type RemoveFalsy<T> = T extends false | undefined | null ? never : T;
type Falsy<T> = T extends false | undefined | null ? T : never;

export function mapOutFalsy<T>(obs: IObservable<T>): IObservable<IObservable<RemoveFalsy<T>> | Falsy<T>> {
	const nonUndefinedObs = derivedObservableWithCache<T | undefined | null | false>(undefined, (reader, lastValue) => obs.read(reader) || lastValue);

	return derivedOpts({
		debugName: () => `${obs.debugName}.mapOutFalsy`
	}, reader => {
		nonUndefinedObs.read(reader);
		const val = obs.read(reader);
		if (!val) {
			return undefined as Falsy<T>;
		}

		return nonUndefinedObs as IObservable<RemoveFalsy<T>>;
	});
}

export function observeElementPosition(element: HTMLElement, store: DisposableStore) {
	consoleObservableLogger.debug(`>>> Entering observeElementPosition(element=${element},store=${store})`);
	const topLeft = getDomNodePagePosition(element);
	const top = observableValue<number>('top', topLeft.top);
	consoleObservableLogger.debug(`observeElementPosition(element=${element},store=${store}): top → ${top}`);
	const left = observableValue<number>('left', topLeft.left);
	consoleObservableLogger.debug(`observeElementPosition(element=${element},store=${store}): left → ${left}`);

	const resizeObserver = new ResizeObserver(() => {
		transaction(tx => {
			const topLeft = getDomNodePagePosition(element);
			top.set(topLeft.top, tx);
			left.set(topLeft.left, tx);
		});
	});

	consoleObservableLogger.debug(`observeElementPosition(element=${element},store=${store}): resizeObserver → ${resizeObserver}`);
	resizeObserver.observe(element);

	store.add(toDisposable(() => resizeObserver.disconnect()));

	consoleObservableLogger.debug(`<<< Exiting observeElementPosition(element=${element},store=${store})`);
	return {
		top,
		left
	};
}

export function rectToProps(fn: (reader: IReader) => Rect | undefined, debugLocation: DebugLocation = DebugLocation.ofCaller()) {
	return {
		left: derived({ name: 'editor.validOverlay.left' }, reader => /** @description left */ fn(reader)?.left, debugLocation),
		top: derived({ name: 'editor.validOverlay.top' }, reader => /** @description top */ fn(reader)?.top, debugLocation),
		width: derived({ name: 'editor.validOverlay.width' }, reader => {
			/** @description width */
			const val = fn(reader);
			if (!val) {
				return undefined;
			}
			return val.width;
		}, debugLocation),
		height: derived({ name: 'editor.validOverlay.height' }, reader => {
			/** @description height */
			const val = fn(reader);
			if (!val) {
				return undefined;
			}
			return val.height;
		}, debugLocation),
	};
}

export type FirstFnArg<T> = T extends (arg: infer U) => any ? U : never;


export function observeEditorBoundingClientRect(editor: ICodeEditor, store: DisposableStore): IObservable<DOMRectReadOnly> {
	const dom = editor.getContainerDomNode()!;
	consoleObservableLogger.debug(`observeEditorBoundingClientRect(editor=${editor},store=${store}): dom → ${dom}`);
	const initialDomRect = observableValue('domRect', dom.getBoundingClientRect());
	store.add(editor.onDidLayoutChange(e => {
		consoleObservableLogger.debug(`>>> Entering observeEditorBoundingClientRect(editor=${editor},store=${store})`);
		initialDomRect.set(dom.getBoundingClientRect(), undefined);
	}));
	return initialDomRect;
}
