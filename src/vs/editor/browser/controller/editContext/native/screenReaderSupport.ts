consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode } from '../../../../../base/browser/fastDomNode.js';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { EditorOption } from '../../../../common/config/editorOptions.js';
import { FontInfo } from '../../../../common/config/fontInfo.js';
import { Selection } from '../../../../common/core/selection.js';
import { ViewConfigurationChangedEvent, ViewCursorStateChangedEvent } from '../../../../common/viewEvents.js';
import { ViewContext } from '../../../../common/viewModel/viewContext.js';
import { applyFontInfo } from '../../../config/domFontInfo.js';
import { IEditorAriaOptions } from '../../../editorBrowser.js';
import { RestrictedRenderingContext, RenderingContext, HorizontalPosition } from '../../../view/renderingContext.js';
import { ViewController } from '../../../view/viewController.js';
import { ariaLabelForScreenReaderContent } from '../screenReaderUtils.js';
import { RichScreenReaderContent } from './screenReaderContentRich.js';
import { SimpleScreenReaderContent } from './screenReaderContentSimple.js';
import { IScreenReaderContent } from './screenReaderUtils.js';

export class ScreenReaderSupport extends Disposable {

	// Configuration values
	private _contentLeft: number = 1;
	private _contentWidth: number = 1;
	private _contentHeight: number = 1;
	private _divWidth: number = 1;
	private _fontInfo!: FontInfo;
	private _renderRichContent: boolean | undefined;

	private _primarySelection: Selection = new Selection(1, 1, 1, 1);
	private _primaryCursorVisibleRange: HorizontalPosition | null = null;
	private readonly _state: MutableDisposable<IScreenReaderContent>;

	constructor(
		private readonly _domNode: FastDomNode<HTMLElement>,
		private readonly _context: ViewContext,
		private readonly _viewController: ViewController,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IAccessibilityService private readonly _accessibilityService: IAccessibilityService
	) {
		super();
		this._state = this._register(new MutableDisposable<IScreenReaderContent>());
		this._instantiateScreenReaderContent();
		this._updateConfigurationSettings();
		this._updateDomAttributes();
	}

	public onWillPaste(): void {
		consoleObservableLogger.debug('>>> Entering onWillPaste()');
		this._state.value?.onWillPaste();
		consoleObservableLogger.debug('<<< Exiting onWillPaste()');
	}

	public onWillCut(): void {
		consoleObservableLogger.debug('>>> Entering onWillCut()');
		this._state.value?.onWillCut();
		consoleObservableLogger.debug('<<< Exiting onWillCut()');
	}

	public handleFocusChange(newFocusValue: boolean): void {
		consoleObservableLogger.debug(`>>> Entering handleFocusChange(newFocusValue=${newFocusValue})`);
		this._state.value?.onFocusChange(newFocusValue);
		this.writeScreenReaderContent();
		consoleObservableLogger.debug(`<<< Exiting handleFocusChange(newFocusValue=${newFocusValue})`);
	}

	public onConfigurationChanged(e: ViewConfigurationChangedEvent): void {
		this._instantiateScreenReaderContent();
		this._updateConfigurationSettings();
		this._updateDomAttributes();
		if (e.hasChanged(EditorOption.accessibilitySupport)) {
			consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
			this.writeScreenReaderContent();
			consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		}
	}

	private _instantiateScreenReaderContent(): void {
		const renderRichContent = this._context.configuration.options.get(EditorOption.renderRichScreenReaderContent);
		consoleObservableLogger.debug(`_instantiateScreenReaderContent(): renderRichContent → ${renderRichContent}`);
		consoleObservableLogger.debug('>>> Entering _instantiateScreenReaderContent()');
		if (this._renderRichContent !== renderRichContent) {
			this._renderRichContent = renderRichContent;
			this._state.value = this._createScreenReaderContent(renderRichContent);
			consoleObservableLogger.debug(`_instantiateScreenReaderContent(): this._renderRichContent → ${this._renderRichContent}`);
		}
	}

	private _createScreenReaderContent(renderRichContent: boolean): IScreenReaderContent {
		if (renderRichContent) {
			consoleObservableLogger.debug(`>>> Entering _createScreenReaderContent(renderRichContent=${renderRichContent})`);
			consoleObservableLogger.debug(`<<< Exiting _createScreenReaderContent(renderRichContent=${renderRichContent})`);
			return new RichScreenReaderContent(this._domNode, this._context, this._viewController, this._accessibilityService);
		} else {
			return new SimpleScreenReaderContent(this._domNode, this._context, this._viewController, this._accessibilityService);
		}
	}

	private _updateConfigurationSettings(): void {
		consoleObservableLogger.debug('>>> Entering _updateConfigurationSettings()');
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`_updateConfigurationSettings(): layoutInfo → ${layoutInfo}`);
		const wrappingColumn = layoutInfo.wrappingColumn;
		this._contentLeft = layoutInfo.contentLeft;
		this._contentWidth = layoutInfo.contentWidth;
		consoleObservableLogger.debug(`_updateConfigurationSettings(): this._contentLeft → ${this._contentLeft}`);
		this._contentHeight = layoutInfo.height;
		this._fontInfo = options.get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`_updateConfigurationSettings(): this._contentWidth → ${this._contentWidth}`);
		this._divWidth = Math.round(wrappingColumn * this._fontInfo.typicalHalfwidthCharacterWidth);
		this._state.value?.onConfigurationChanged(options);
		consoleObservableLogger.debug(`_updateConfigurationSettings(): this._contentHeight → ${this._contentHeight}`);
	}

	private _updateDomAttributes(): void {
		consoleObservableLogger.debug('>>> Entering _updateDomAttributes()');
		const options = this._context.configuration.options;
		this._domNode.domNode.setAttribute('role', 'textbox');
		this._domNode.domNode.setAttribute('aria-required', options.get(EditorOption.ariaRequired) ? 'true' : 'false');
		this._domNode.domNode.setAttribute('aria-multiline', 'true');
		this._domNode.domNode.setAttribute('aria-autocomplete', options.get(EditorOption.readOnly) ? 'none' : 'both');
		this._domNode.domNode.setAttribute('aria-roledescription', localize('editor', "editor"));
		this._domNode.domNode.setAttribute('aria-label', ariaLabelForScreenReaderContent(options, this._keybindingService));
		const tabSize = this._context.viewModel.model.getOptions().tabSize;
		consoleObservableLogger.debug(`_updateDomAttributes(): tabSize → ${tabSize}`);
		const spaceWidth = options.get(EditorOption.fontInfo).spaceWidth;
		consoleObservableLogger.debug(`_updateDomAttributes(): spaceWidth → ${spaceWidth}`);
		this._domNode.domNode.style.tabSize = `${tabSize * spaceWidth}px`;
		const wordWrapOverride2 = options.get(EditorOption.wordWrapOverride2);
		consoleObservableLogger.debug(`_updateDomAttributes(): wordWrapOverride2 → ${wordWrapOverride2}`);
		const wordWrapOverride1 = (wordWrapOverride2 === 'inherit' ? options.get(EditorOption.wordWrapOverride1) : wordWrapOverride2);
		consoleObservableLogger.debug(`_updateDomAttributes(): wordWrapOverride1 → ${wordWrapOverride1}`);
		const wordWrap = (wordWrapOverride1 === 'inherit' ? options.get(EditorOption.wordWrap) : wordWrapOverride1);
		consoleObservableLogger.debug(`_updateDomAttributes(): wordWrap → ${wordWrap}`);
		this._domNode.domNode.style.textWrap = wordWrap === 'off' ? 'nowrap' : 'wrap';
		consoleObservableLogger.debug('<<< Exiting _updateDomAttributes()');
	}

	public onCursorStateChanged(e: ViewCursorStateChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
		this._primarySelection = e.selections[0] ?? new Selection(1, 1, 1, 1);
		consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
	}

	public prepareRender(ctx: RenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
		this.writeScreenReaderContent();
		this._primaryCursorVisibleRange = ctx.visibleRangeForPosition(this._primarySelection.getPosition());
		consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
	}

	public render(ctx: RestrictedRenderingContext): void {
		if (!this._primaryCursorVisibleRange) {
			consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
			// The primary cursor is outside the viewport => place textarea to the top left
			this._renderAtTopLeft();
			consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
			return;
		}

		const editorScrollLeft = this._context.viewLayout.getCurrentScrollLeft();
		consoleObservableLogger.debug(`render(ctx=${ctx}): editorScrollLeft → ${editorScrollLeft}`);
		const left = this._contentLeft + this._primaryCursorVisibleRange.left - editorScrollLeft;
		if (left < this._contentLeft || left > this._contentLeft + this._contentWidth) {
			// cursor is outside the viewport
			this._renderAtTopLeft();
			return;
		}

		const editorScrollTop = this._context.viewLayout.getCurrentScrollTop();
		consoleObservableLogger.debug(`render(ctx=${ctx}): editorScrollTop → ${editorScrollTop}`);
		const positionLineNumber = this._primarySelection.positionLineNumber;
		const top = this._context.viewLayout.getVerticalOffsetForLineNumber(positionLineNumber) - editorScrollTop;
		consoleObservableLogger.debug(`render(ctx=${ctx}): top → ${top}`);
		if (top < 0 || top > this._contentHeight) {
			// cursor is outside the viewport
			this._renderAtTopLeft();
			return;
		}

		// The <div> where we render the screen reader content does not support variable line heights,
		// all the lines must have the same height. We use the line height of the cursor position as the
		// line height for all lines.
		const lineHeight = this._context.viewLayout.getLineHeightForLineNumber(positionLineNumber);
		consoleObservableLogger.debug(`render(ctx=${ctx}): lineHeight → ${lineHeight}`);
		this._doRender(top, this._contentLeft, this._divWidth, lineHeight);
		this._state.value?.updateScrollTop(this._primarySelection);
	}

	private _renderAtTopLeft(): void {
		consoleObservableLogger.debug('>>> Entering _renderAtTopLeft()');
		this._doRender(0, 0, this._contentWidth, 1);
		consoleObservableLogger.debug('<<< Exiting _renderAtTopLeft()');
	}

	private _doRender(top: number, left: number, width: number, height: number): void {
		consoleObservableLogger.debug(`>>> Entering _doRender(top=${top},left=${left},width=${width},height=${height})`);
		// For correct alignment of the screen reader content, we need to apply the correct font
		applyFontInfo(this._domNode, this._fontInfo);

		this._domNode.setTop(top);
		this._domNode.setLeft(left);
		this._domNode.setWidth(width);
		this._domNode.setHeight(height);
		this._domNode.setLineHeight(height);
		consoleObservableLogger.debug(`<<< Exiting _doRender(top=${top},left=${left},width=${width},height=${height})`);
	}

	public setAriaOptions(options: IEditorAriaOptions): void {
		if (options.activeDescendant) {
			consoleObservableLogger.debug(`>>> Entering setAriaOptions(options=${options})`);
			this._domNode.setAttribute('aria-haspopup', 'true');
			this._domNode.setAttribute('aria-autocomplete', 'list');
			consoleObservableLogger.debug(`<<< Exiting setAriaOptions(options=${options})`);
			this._domNode.setAttribute('aria-activedescendant', options.activeDescendant);
		} else {
			this._domNode.setAttribute('aria-haspopup', 'false');
			this._domNode.setAttribute('aria-autocomplete', 'both');
			this._domNode.removeAttribute('aria-activedescendant');
		}
		if (options.role) {
			this._domNode.setAttribute('role', options.role);
		}
	}

	public writeScreenReaderContent(): void {
		consoleObservableLogger.debug('>>> Entering writeScreenReaderContent()');
		this._state.value?.updateScreenReaderContent(this._primarySelection);
		consoleObservableLogger.debug('<<< Exiting writeScreenReaderContent()');
	}
}
