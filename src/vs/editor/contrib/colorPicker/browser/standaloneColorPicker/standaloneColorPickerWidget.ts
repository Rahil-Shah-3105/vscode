/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../colorPicker.css';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IEditorHoverRenderContext } from '../../../hover/browser/hoverTypes.js';
import { ContentWidgetPositionPreference, ICodeEditor, IContentWidget, IContentWidgetPosition } from '../../../../browser/editorBrowser.js';
import { PositionAffinity } from '../../../../common/model.js';
import { Position } from '../../../../common/core/position.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { EditorHoverStatusBar } from '../../../hover/browser/contentHoverStatusBar.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { Emitter } from '../../../../../base/common/event.js';
import { EditorOption } from '../../../../common/config/editorOptions.js';
import { IColorInformation } from '../../../../common/languages.js';
import { ILanguageFeaturesService } from '../../../../common/services/languageFeatures.js';
import { IContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { IRange } from '../../../../common/core/range.js';
import { DefaultDocumentColorProvider } from '../defaultDocumentColorProvider.js';
import { IEditorWorkerService } from '../../../../common/services/editorWorker.js';
import { StandaloneColorPickerHover, StandaloneColorPickerParticipant, StandaloneColorPickerRenderedParts } from './standaloneColorPickerParticipant.js';
import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { InsertButton } from '../colorPickerParts/colorPickerInsertButton.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';

class StandaloneColorPickerResult {
	// The color picker result consists of: an array of color results and a boolean indicating if the color was found in the editor
	constructor(
		public readonly value: StandaloneColorPickerHover,
		public readonly foundInEditor: boolean
	) { }
}

const PADDING = 8;
const CLOSE_BUTTON_WIDTH = 22;

export class StandaloneColorPickerWidget extends Disposable implements IContentWidget {

	static readonly ID = 'editor.contrib.standaloneColorPickerWidget';
	readonly allowEditorOverflow = true;

	private readonly _position: Position | undefined = undefined;
	private readonly _standaloneColorPickerParticipant: StandaloneColorPickerParticipant;

	private _body: HTMLElement = document.createElement('div');
	private _colorHover: StandaloneColorPickerHover | null = null;
	private _selectionSetInEditor: boolean = false;
	private _selections: IRange[];

	private readonly _onResult = this._register(new Emitter<StandaloneColorPickerResult>());
	public readonly onResult = this._onResult.event;

	private readonly _renderedHoverParts: MutableDisposable<StandaloneColorPickerRenderedParts> = this._register(new MutableDisposable());
	private readonly _renderedStatusBar: MutableDisposable<EditorHoverStatusBar> = this._register(new MutableDisposable());

	constructor(
		private readonly _editor: ICodeEditor,
		private readonly _standaloneColorPickerVisible: IContextKey<boolean>,
		private readonly _standaloneColorPickerFocused: IContextKey<boolean>,
		@IInstantiationService _instantiationService: IInstantiationService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@ILanguageFeaturesService private readonly _languageFeaturesService: ILanguageFeaturesService,
		@IEditorWorkerService private readonly _editorWorkerService: IEditorWorkerService,
		@IHoverService private readonly _hoverService: IHoverService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_standaloneColorPickerVisible=${_standaloneColorPickerVisible},_standaloneColorPickerFocused=${_standaloneColorPickerFocused},_instantiationService=${_instantiationService},_keybindingService=${_keybindingService},_languageFeaturesService=${_languageFeaturesService},_editorWorkerService=${_editorWorkerService},_hoverService=${_hoverService})`);
		this._standaloneColorPickerVisible.set(true);
		this._standaloneColorPickerParticipant = _instantiationService.createInstance(StandaloneColorPickerParticipant, this._editor);
		this._position = this._editor._getViewModel()?.getPrimaryCursorState().modelState.position;
		const editorSelection = this._editor.getSelection();
		this._selections = this._editor.getSelections() ?? [];
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_standaloneColorPickerVisible=${_standaloneColorPickerVisible},_standaloneColorPickerFocused=${_standaloneColorPickerFocused},_instantiationService=${_instantiationService},_keybindingService=${_keybindingService},_languageFeaturesService=${_languageFeaturesService},_editorWorkerService=${_editorWorkerService},_hoverService=${_hoverService}): editorSelection → ${editorSelection}`);
		const selection = editorSelection ?
			{
				startLineNumber: editorSelection.startLineNumber,
				startColumn: editorSelection.startColumn,
				endLineNumber: editorSelection.endLineNumber,
				endColumn: editorSelection.endColumn
			} : { startLineNumber: 0, endLineNumber: 0, endColumn: 0, startColumn: 0 };
		const focusTracker = this._register(dom.trackFocus(this._body));
		consoleObservableLogger.debug(`constructor(_editor=${_editor},_standaloneColorPickerVisible=${_standaloneColorPickerVisible},_standaloneColorPickerFocused=${_standaloneColorPickerFocused},_instantiationService=${_instantiationService},_keybindingService=${_keybindingService},_languageFeaturesService=${_languageFeaturesService},_editorWorkerService=${_editorWorkerService},_hoverService=${_hoverService}): focusTracker → ${focusTracker}`);
		this._register(focusTracker.onDidBlur(_ => {
			this.hide();
		}));
		this._register(focusTracker.onDidFocus(_ => {
			this.focus();
		}));
		// When the cursor position changes, hide the color picker
		this._register(this._editor.onDidChangeCursorPosition(() => {
			// Do not hide the color picker when the cursor changes position due to the keybindings
			if (!this._selectionSetInEditor) {
				this.hide();
			} else {
				this._selectionSetInEditor = false;
			}
			this._selections = this._editor.getSelections() ?? [];
			consoleObservableLogger.debug(`constructor(_editor=${_editor},_standaloneColorPickerVisible=${_standaloneColorPickerVisible},_standaloneColorPickerFocused=${_standaloneColorPickerFocused},_instantiationService=${_instantiationService},_keybindingService=${_keybindingService},_languageFeaturesService=${_languageFeaturesService},_editorWorkerService=${_editorWorkerService},_hoverService=${_hoverService}): this._selectionSetInEditor → ${this._selectionSetInEditor}`);
		}));
		this._register(this._editor.onMouseMove((e) => {
			const classList = e.target.element?.classList;
			if (classList && classList.contains('colorpicker-color-decoration')) {
				this.hide();
			}
		}));
		this._register(this.onResult((result) => {
			this._render(result.value, result.foundInEditor);
		}));
		this._start(selection);
		this._body.style.zIndex = '50';
		consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor},_standaloneColorPickerVisible=${_standaloneColorPickerVisible},_standaloneColorPickerFocused=${_standaloneColorPickerFocused},_instantiationService=${_instantiationService},_keybindingService=${_keybindingService},_languageFeaturesService=${_languageFeaturesService},_editorWorkerService=${_editorWorkerService},_hoverService=${_hoverService})`);
		this._editor.addContentWidget(this);
	}

	public updateEditor() {
		consoleObservableLogger.debug('>>> Entering updateEditor()');
		if (this._colorHover) {
			this._standaloneColorPickerParticipant.updateEditorModel(this._colorHover, this._selections);
			consoleObservableLogger.debug('<<< Exiting updateEditor()');
		}
	}

	public getId(): string {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return StandaloneColorPickerWidget.ID;
	}

	public getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._body;
	}

	public getPosition(): IContentWidgetPosition | null {
		if (!this._position) {
			consoleObservableLogger.debug('>>> Entering getPosition()');
			consoleObservableLogger.debug('<<< Exiting getPosition()');
			return null;
		}
		const positionPreference = this._editor.getOption(EditorOption.hover).above;
		return {
			position: this._position,
			secondaryPosition: this._position,
			preference: positionPreference ? [ContentWidgetPositionPreference.ABOVE, ContentWidgetPositionPreference.BELOW] : [ContentWidgetPositionPreference.BELOW, ContentWidgetPositionPreference.ABOVE],
			positionAffinity: PositionAffinity.None
		};
	}

	public hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		this.dispose();
		this._standaloneColorPickerVisible.set(false);
		this._standaloneColorPickerFocused.set(false);
		this._editor.removeContentWidget(this);
		this._editor.focus();
		consoleObservableLogger.debug('<<< Exiting hide()');
	}

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this._standaloneColorPickerFocused.set(true);
		this._body.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	private async _start(selection: IRange) {
		consoleObservableLogger.debug(`>>> Entering _start(selection=${selection})`);
		const computeAsyncResult = await this._computeAsync(selection);
		if (!computeAsyncResult) {
			return;
		}
		this._onResult.fire(new StandaloneColorPickerResult(computeAsyncResult.result, computeAsyncResult.foundInEditor));
		consoleObservableLogger.debug(`_start(selection=${selection}): computeAsyncResult → ${computeAsyncResult}`);
	}

	private async _computeAsync(range: IRange): Promise<{ result: StandaloneColorPickerHover; foundInEditor: boolean } | null> {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _computeAsync(range=${range})`);
			consoleObservableLogger.debug(`<<< Exiting _computeAsync(range=${range})`);
			return null;
		}
		const colorInfo: IColorInformation = {
			range: range,
			color: { red: 0, green: 0, blue: 0, alpha: 1 }
		};
		const colorHoverResult: { colorHover: StandaloneColorPickerHover; foundInEditor: boolean } | null = await this._standaloneColorPickerParticipant.createColorHover(colorInfo, new DefaultDocumentColorProvider(this._editorWorkerService), this._languageFeaturesService.colorProvider);
		if (!colorHoverResult) {
			return null;
		}
		return { result: colorHoverResult.colorHover, foundInEditor: colorHoverResult.foundInEditor };
	}

	private _render(colorHover: StandaloneColorPickerHover, foundInEditor: boolean) {
		consoleObservableLogger.debug(`>>> Entering _render(colorHover=${colorHover},foundInEditor=${foundInEditor})`);
		const fragment = document.createDocumentFragment();
		this._renderedStatusBar.value = this._register(new EditorHoverStatusBar(this._keybindingService, this._hoverService));
		consoleObservableLogger.debug(`_render(colorHover=${colorHover},foundInEditor=${foundInEditor}): fragment → ${fragment}`);

		const context: IEditorHoverRenderContext = {
			fragment,
			statusBar: this._renderedStatusBar.value,
			onContentsChanged: () => { },
			setMinimumDimensions: () => { },
			hide: () => this.hide(),
			focus: () => this.focus()
		};

		this._colorHover = colorHover;
		this._renderedHoverParts.value = this._standaloneColorPickerParticipant.renderHoverParts(context, [colorHover]);
		consoleObservableLogger.debug(`_render(colorHover=${colorHover},foundInEditor=${foundInEditor}): this._colorHover → ${this._colorHover}`);
		if (!this._renderedHoverParts.value) {
			this._renderedStatusBar.clear();
			this._renderedHoverParts.clear();
			return;
		}
		const colorPicker = this._renderedHoverParts.value.colorPicker;
		this._body.classList.add('standalone-colorpicker-body');
		this._body.style.maxHeight = Math.max(this._editor.getLayoutInfo().height / 4, 250) + 'px';
		this._body.style.maxWidth = Math.max(this._editor.getLayoutInfo().width * 0.66, 500) + 'px';
		this._body.tabIndex = 0;
		this._body.appendChild(fragment);
		colorPicker.layout();

		const colorPickerBody = colorPicker.body;
		const saturationBoxWidth = colorPickerBody.saturationBox.domNode.clientWidth;
		const widthOfOriginalColorBox = colorPickerBody.domNode.clientWidth - saturationBoxWidth - CLOSE_BUTTON_WIDTH - PADDING;
		const enterButton: InsertButton | null = colorPicker.body.enterButton;
		enterButton?.onClicked(() => {
			this.updateEditor();
			this.hide();
		});
		const colorPickerHeader = colorPicker.header;
		const pickedColorNode = colorPickerHeader.pickedColorNode;
		pickedColorNode.style.width = saturationBoxWidth + PADDING + 'px';
		const originalColorNode = colorPickerHeader.originalColorNode;
		originalColorNode.style.width = widthOfOriginalColorBox + 'px';
		const closeButton = colorPicker.header.closeButton;
		closeButton?.onClicked(() => {
			this.hide();
		});
		// When found in the editor, highlight the selection in the editor
		if (foundInEditor) {
			if (enterButton) {
				enterButton.button.textContent = 'Replace';
			}
			this._selectionSetInEditor = true;
			this._editor.setSelection(colorHover.range);
			consoleObservableLogger.debug(`_render(colorHover=${colorHover},foundInEditor=${foundInEditor}): this._selectionSetInEditor → ${this._selectionSetInEditor}`);
		}
		this._editor.layoutContentWidget(this);
		consoleObservableLogger.debug(`<<< Exiting _render(colorHover=${colorHover},foundInEditor=${foundInEditor})`);
	}
}
