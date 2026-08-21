consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { compareBy, numberComparator } from '../../../../../base/common/arrays.js';
import { findFirstMax } from '../../../../../base/common/arraysFind.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../../browser/editorBrowser.js';
import { Position } from '../../../../common/core/position.js';
import { Range } from '../../../../common/core/range.js';
import { TextReplacement } from '../../../../common/core/edits/textEdit.js';
import { CompletionItemInsertTextRule, CompletionItemKind, SelectedSuggestionInfo } from '../../../../common/languages.js';
import { ITextModel } from '../../../../common/model.js';
import { singleTextEditAugments, singleTextRemoveCommonPrefix } from './singleTextEditHelpers.js';
import { SnippetParser } from '../../../snippet/browser/snippetParser.js';
import { SnippetSession } from '../../../snippet/browser/snippetSession.js';
import { CompletionItem } from '../../../suggest/browser/suggest.js';
import { SuggestController } from '../../../suggest/browser/suggestController.js';
import { ObservableCodeEditor } from '../../../../browser/observableCodeEditor.js';
import { observableFromEvent } from '../../../../../base/common/observable.js';

export class SuggestWidgetAdaptor extends Disposable {
	private isSuggestWidgetVisible: boolean = false;
	private isShiftKeyPressed = false;
	private _isActive = false;
	private _currentSuggestItemInfo: SuggestItemInfo | undefined = undefined;
	public get selectedItem(): SuggestItemInfo | undefined {
		return this._currentSuggestItemInfo;
	}
	private _onDidSelectedItemChange = this._register(new Emitter<void>());
	public readonly onDidSelectedItemChange: Event<void> = this._onDidSelectedItemChange.event;

	constructor(
		private readonly editor: ICodeEditor,
		private readonly suggestControllerPreselector: () => TextReplacement | undefined,
		private readonly onWillAccept: (item: SuggestItemInfo) => void,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept})`);

		// See the command acceptAlternativeSelectedSuggestion that is bound to shift+tab
		this._register(editor.onKeyDown(e => {
			if (e.shiftKey && !this.isShiftKeyPressed) {
				this.isShiftKeyPressed = true;
				this.update(this._isActive);
				consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): this.isShiftKeyPressed → ${this.isShiftKeyPressed}`);
			}
		}));
		this._register(editor.onKeyUp(e => {
			if (e.shiftKey && this.isShiftKeyPressed) {
				this.isShiftKeyPressed = false;
				this.update(this._isActive);
			}
		}));

		const suggestController = SuggestController.get(this.editor);
		consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): suggestController → ${suggestController}`);
		if (suggestController) {
			this._register(suggestController.registerSelector({
				priority: 100,
				select: (model, pos, suggestItems) => {
					const textModel = this.editor.getModel();
					consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): textModel → ${textModel}`);
					if (!textModel) {
						// Should not happen
						return -1;
					}

					const i = this.suggestControllerPreselector();
					const itemToPreselect = i ? singleTextRemoveCommonPrefix(i, textModel) : undefined;
					consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): itemToPreselect → ${itemToPreselect}`);
					if (!itemToPreselect) {
						return -1;
					}
					const position = Position.lift(pos);
					consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): position → ${position}`);

					const candidates = suggestItems
						.map((suggestItem, index) => {
							const suggestItemInfo = SuggestItemInfo.fromSuggestion(suggestController, textModel, position, suggestItem, this.isShiftKeyPressed);
							const suggestItemTextEdit = singleTextRemoveCommonPrefix(suggestItemInfo.getSingleTextEdit(), textModel);
							const valid = singleTextEditAugments(itemToPreselect, suggestItemTextEdit);
							return { index, valid, prefixLength: suggestItemTextEdit.text.length, suggestItem };
						})
						.filter(item => item && item.valid && item.prefixLength > 0);

					const result = findFirstMax(
						candidates,
						compareBy(s => s.prefixLength, numberComparator)
					);
					consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): result → ${result}`);
					return result ? result.index : -1;
				}
			}));

			let isBoundToSuggestWidget = false;
			consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): isBoundToSuggestWidget → ${isBoundToSuggestWidget}`);
			const bindToSuggestWidget = () => {
				consoleObservableLogger.debug('>>> Entering bindToSuggestWidget()');
				if (isBoundToSuggestWidget) {
					return;
				}
				isBoundToSuggestWidget = true;

				this._register(suggestController.widget.value.onDidShow(() => {
					this.isSuggestWidgetVisible = true;
					this.update(true);
					consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): this.isSuggestWidgetVisible → ${this.isSuggestWidgetVisible}`);
				}));
				this._register(suggestController.widget.value.onDidHide(() => {
					consoleObservableLogger.debug(`bindToSuggestWidget(): this.isSuggestWidgetVisible → ${this.isSuggestWidgetVisible}`);
					this.isSuggestWidgetVisible = false;
					this.update(false);
				}));
				this._register(suggestController.widget.value.onDidFocus(() => {
					this.isSuggestWidgetVisible = true;
					this.update(true);
				}));
			};

			this._register(Event.once(suggestController.model.onDidTrigger)(e => {
				bindToSuggestWidget();
			}));

			this._register(suggestController.onWillInsertSuggestItem(e => {
				const position = this.editor.getPosition();
				const model = this.editor.getModel();
				consoleObservableLogger.debug(`constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept}): model → ${model}`);
				if (!position || !model) { return undefined; }

				const suggestItemInfo = SuggestItemInfo.fromSuggestion(
					suggestController,
					model,
					position,
					e.item,
					this.isShiftKeyPressed
				);

				this.onWillAccept(suggestItemInfo);
			}));
		}
		this.update(this._isActive);
		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},suggestControllerPreselector=${suggestControllerPreselector},onWillAccept=${onWillAccept})`);
	}

	private update(newActive: boolean): void {
		const newInlineCompletion = this.getSuggestItemInfo();
		consoleObservableLogger.debug(`update(newActive=${newActive}): newInlineCompletion → ${newInlineCompletion}`);

		if (this._isActive !== newActive || !suggestItemInfoEquals(this._currentSuggestItemInfo, newInlineCompletion)) {
			consoleObservableLogger.debug(`>>> Entering update(newActive=${newActive})`);
			this._isActive = newActive;
			this._currentSuggestItemInfo = newInlineCompletion;
			consoleObservableLogger.debug(`update(newActive=${newActive}): this._isActive → ${this._isActive}`);

			this._onDidSelectedItemChange.fire();
			consoleObservableLogger.debug(`<<< Exiting update(newActive=${newActive})`);
			consoleObservableLogger.debug(`update(newActive=${newActive}): this._currentSuggestItemInfo → ${this._currentSuggestItemInfo}`);
		}
	}

	private getSuggestItemInfo(): SuggestItemInfo | undefined {
		const suggestController = SuggestController.get(this.editor);
		consoleObservableLogger.debug(`getSuggestItemInfo(): suggestController → ${suggestController}`);
		consoleObservableLogger.debug('>>> Entering getSuggestItemInfo()');
		if (!suggestController || !this.isSuggestWidgetVisible) {
			return undefined;
		}

		const focusedItem = suggestController.widget.value.getFocusedItem();
		consoleObservableLogger.debug(`getSuggestItemInfo(): focusedItem → ${focusedItem}`);
		const position = this.editor.getPosition();
		consoleObservableLogger.debug(`getSuggestItemInfo(): position → ${position}`);
		const model = this.editor.getModel();
		consoleObservableLogger.debug(`getSuggestItemInfo(): model → ${model}`);

		if (!focusedItem || !position || !model) {
		consoleObservableLogger.debug('<<< Exiting getSuggestItemInfo()');
			return undefined;
		}

		return SuggestItemInfo.fromSuggestion(
			suggestController,
			model,
			position,
			focusedItem.item,
			this.isShiftKeyPressed
		);
	}

	public stopForceRenderingAbove(): void {
		consoleObservableLogger.debug('>>> Entering stopForceRenderingAbove()');
		const suggestController = SuggestController.get(this.editor);
		consoleObservableLogger.debug(`stopForceRenderingAbove(): suggestController → ${suggestController}`);
		suggestController?.stopForceRenderingAbove();
		consoleObservableLogger.debug('<<< Exiting stopForceRenderingAbove()');
	}

	public forceRenderingAbove(): void {
		consoleObservableLogger.debug('>>> Entering forceRenderingAbove()');
		const suggestController = SuggestController.get(this.editor);
		consoleObservableLogger.debug(`forceRenderingAbove(): suggestController → ${suggestController}`);
		suggestController?.forceRenderingAbove();
		consoleObservableLogger.debug('<<< Exiting forceRenderingAbove()');
	}
}

export class SuggestItemInfo {
	public static fromSuggestion(suggestController: SuggestController, model: ITextModel, position: Position, item: CompletionItem, toggleMode: boolean): SuggestItemInfo {
		let { insertText } = item.completion;
		let isSnippetText = false;
		if (item.completion.insertTextRules! & CompletionItemInsertTextRule.InsertAsSnippet) {
			consoleObservableLogger.debug(`>>> Entering fromSuggestion(suggestController=${suggestController},model=${model},position=${position},item=${item},toggleMode=${toggleMode})`);
			const snippet = new SnippetParser().parse(insertText);

			consoleObservableLogger.debug(`fromSuggestion(suggestController=${suggestController},model=${model},position=${position},item=${item},toggleMode=${toggleMode}): snippet → ${snippet}`);
			if (snippet.children.length < 100) {
				// Adjust whitespace is expensive.
				SnippetSession.adjustWhitespace(model, position, true, snippet);
			}

			insertText = snippet.toString();
			consoleObservableLogger.debug(`<<< Exiting fromSuggestion(suggestController=${suggestController},model=${model},position=${position},item=${item},toggleMode=${toggleMode})`);
			isSnippetText = true;
		}

		const info = suggestController.getOverwriteInfo(item, toggleMode);

		consoleObservableLogger.debug(`fromSuggestion(suggestController=${suggestController},model=${model},position=${position},item=${item},toggleMode=${toggleMode}): info → ${info}`);
		return new SuggestItemInfo(
			Range.fromPositions(
				position.delta(0, -info.overwriteBefore),
				position.delta(0, Math.max(info.overwriteAfter, 0))
			),
			insertText,
			item.completion.kind,
			isSnippetText,
			item.container.incomplete ?? false,
		);
	}

	private constructor(
		public readonly range: Range,
		public readonly insertText: string,
		public readonly completionItemKind: CompletionItemKind,
		public readonly isSnippetText: boolean,
		public readonly listIncomplete: boolean,
	) { }

	public equals(other: SuggestItemInfo): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.range.equalsRange(other.range)
			&& this.insertText === other.insertText
			&& this.completionItemKind === other.completionItemKind
			&& this.isSnippetText === other.isSnippetText;
	}

	public toSelectedSuggestionInfo(): SelectedSuggestionInfo {
		consoleObservableLogger.debug('>>> Entering toSelectedSuggestionInfo()');
		consoleObservableLogger.debug('<<< Exiting toSelectedSuggestionInfo()');
		return new SelectedSuggestionInfo(this.range, this.insertText, this.completionItemKind, this.isSnippetText);
	}

	public getSingleTextEdit(): TextReplacement {
		consoleObservableLogger.debug('>>> Entering getSingleTextEdit()');
		consoleObservableLogger.debug('<<< Exiting getSingleTextEdit()');
		return new TextReplacement(this.range, this.insertText);
	}
}

function suggestItemInfoEquals(a: SuggestItemInfo | undefined, b: SuggestItemInfo | undefined): boolean {
	if (a === b) {
		consoleObservableLogger.debug(`>>> Entering suggestItemInfoEquals(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting suggestItemInfoEquals(a=${a},b=${b})`);
		return true;
	}
	if (!a || !b) {
		return false;
	}
	return a.equals(b);
}

export class ObservableSuggestWidgetAdapter extends Disposable {
	private readonly _suggestWidgetAdaptor;

	public readonly selectedItem;

	constructor(
		private readonly _editorObs: ObservableCodeEditor,

		private readonly _handleSuggestAccepted: (item: SuggestItemInfo) => void,
		private readonly _suggestControllerPreselector: () => TextReplacement | undefined,
	) {
		super();
		this._suggestWidgetAdaptor = this._register(new SuggestWidgetAdaptor(
			this._editorObs.editor,
			() => {
				this._editorObs.forceUpdate();
				return this._suggestControllerPreselector();
			},
			(item) => this._editorObs.forceUpdate(_tx => {
				/** @description InlineCompletionsController.handleSuggestAccepted */
				this._handleSuggestAccepted(item);
			})
		));
		this.selectedItem = observableFromEvent(this, cb => this._suggestWidgetAdaptor.onDidSelectedItemChange(() => {
			this._editorObs.forceUpdate(_tx => cb(undefined));
		}), () => this._suggestWidgetAdaptor.selectedItem);
	}

	public stopForceRenderingAbove(): void {
		this._suggestWidgetAdaptor.stopForceRenderingAbove();
	}

	public forceRenderingAbove(): void {
		this._suggestWidgetAdaptor.forceRenderingAbove();
	}
}
