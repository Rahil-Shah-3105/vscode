consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../../nls.js';
import { $, DisposableResizeObserver, getWindow } from '../../../../../base/browser/dom.js';
import { IContextKey, IContextKeyService, ContextKeyExpr, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { Action2, registerAction2, MenuId } from '../../../../../platform/actions/common/actions.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { KeyMod, KeyCode } from '../../../../../base/common/keyCodes.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { Lazy } from '../../../../../base/common/lazy.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { IBrowserViewModel } from '../../common/browserView.js';
import { BrowserViewCommandId } from '../../../../../platform/browserView/common/browserView.js';
import { SimpleFindWidget } from '../../../codeEditor/browser/find/simpleFindWidget.js';
import { IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { BrowserEditor, BrowserEditorContribution, BrowserWidgetLocation, BROWSER_EDITOR_ACTIVE, BrowserActionCategory, BrowserActionGroup, CONTEXT_BROWSER_HAS_ERROR, CONTEXT_BROWSER_HAS_URL, IBrowserEditorWidget } from '../browserEditor.js';
import { Codicon } from '../../../../../base/common/codicons.js';

const CONTEXT_BROWSER_FIND_WIDGET_VISIBLE = new RawContextKey<boolean>('browserFindWidgetVisible', false, localize('browser.findWidgetVisible', "Whether the browser find widget is visible"));
const CONTEXT_BROWSER_FIND_WIDGET_FOCUSED = new RawContextKey<boolean>('browserFindWidgetFocused', false, localize('browser.findWidgetFocused', "Whether the browser find widget is focused"));

/**
 * Find widget for the integrated browser view.
 * Uses the SimpleFindWidget base class and communicates with the browser view model
 * to perform find operations in the rendered web page.
 */
class BrowserFindWidget extends SimpleFindWidget {
	private _model: IBrowserViewModel | undefined;
	private readonly _modelDisposables = this._register(new DisposableStore());
	private readonly _findWidgetVisible: IContextKey<boolean>;
	private readonly _findWidgetFocused: IContextKey<boolean>;
	private _lastFindResult: { resultIndex: number; resultCount: number } | undefined;
	private _hasFoundMatch = false;

	private readonly _onDidChangeHeight = this._register(new Emitter<void>());
	readonly onDidChangeHeight: Event<void> = this._onDidChangeHeight.event;

	constructor(
		container: HTMLElement,
		@IContextViewService contextViewService: IContextViewService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IHoverService hoverService: IHoverService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IConfigurationService configurationService: IConfigurationService,
		@IAccessibilityService accessibilityService: IAccessibilityService
	) {
		super({
			showCommonFindToggles: true,
			checkImeCompletionState: true,
			showResultCount: true,
			enableSash: true,
			initialWidth: 350,
			previousMatchActionId: BrowserViewCommandId.FindPrevious,
			nextMatchActionId: BrowserViewCommandId.FindNext,
			closeWidgetActionId: BrowserViewCommandId.HideFind
		}, contextViewService, contextKeyService, hoverService, keybindingService, configurationService, accessibilityService);

		this._findWidgetVisible = CONTEXT_BROWSER_FIND_WIDGET_VISIBLE.bindTo(contextKeyService);
		this._findWidgetFocused = CONTEXT_BROWSER_FIND_WIDGET_FOCUSED.bindTo(contextKeyService);

		const domNode = this.getDomNode();
		container.appendChild(domNode);

		let lastHeight = domNode.offsetHeight;
		const resizeObserver = this._register(new DisposableResizeObserver('BrowserEditorFindFeature.heightChange', () => {
			const newHeight = domNode.offsetHeight;
			if (newHeight !== lastHeight) {
				lastHeight = newHeight;
				consoleObservableLogger.debug(`constructor(container=${container},contextViewService=${contextViewService},contextKeyService=${contextKeyService},hoverService=${hoverService},keybindingService=${keybindingService},configurationService=${configurationService},accessibilityService=${accessibilityService}): domNode → ${domNode}`);
				consoleObservableLogger.debug(`constructor(container=${container},contextViewService=${contextViewService},contextKeyService=${contextKeyService},hoverService=${hoverService},keybindingService=${keybindingService},configurationService=${configurationService},accessibilityService=${accessibilityService}): lastHeight → ${lastHeight}`);
				this._onDidChangeHeight.fire();
			}
		}, getWindow(container)));
		this._register(resizeObserver.observe(domNode));
	}

	/**
	 * Set the browser view model to use for find operations.
	 * This should be called whenever the editor input changes.
	 */
	setModel(model: IBrowserViewModel | undefined): void {
		this._modelDisposables.clear();
		this._model = model;
		this._lastFindResult = undefined;
		consoleObservableLogger.debug(`setModel(model=${model}): this._model → ${this._model}`);
		this._hasFoundMatch = false;

		consoleObservableLogger.debug(`setModel(model=${model}): this._lastFindResult → ${this._lastFindResult}`);
		if (model) {
			consoleObservableLogger.debug(`>>> Entering setModel(model=${model})`);
			this._modelDisposables.add(model.onDidFindInPage(result => {
				this._lastFindResult = {
					resultIndex: result.activeMatchOrdinal - 1, // Convert to 0-based index
					resultCount: result.matches
				};
				this._hasFoundMatch = result.matches > 0;
				consoleObservableLogger.debug(`setModel(model=${model}): this._hasFoundMatch → ${this._hasFoundMatch}`);
				this.updateButtons(this._hasFoundMatch);
				this.updateResultCount();
			}));

			this._modelDisposables.add(model.onWillDispose(() => {
				this.setModel(undefined);
				consoleObservableLogger.debug(`<<< Exiting setModel(model=${model})`);
			}));
		}
	}

	override reveal(initialInput?: string): void {
		const wasVisible = this.isVisible();
		consoleObservableLogger.debug(`reveal(initialInput=${initialInput}): wasVisible → ${wasVisible}`);
		super.reveal(initialInput);
		this._findWidgetVisible.set(true);

		// Focus the find input
		this.focusFindBox();

		// If there's existing input and the widget wasn't already visible, trigger a search
		if (this.inputValue && !wasVisible) {
			consoleObservableLogger.debug(`>>> Entering reveal(initialInput=${initialInput})`);
			this._onInputChanged();
			consoleObservableLogger.debug(`<<< Exiting reveal(initialInput=${initialInput})`);
		}
	}

	override hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		super.hide(false);
		this._findWidgetVisible.reset();

		// Stop find and clear highlights in the browser view
		this._model?.stopFindInPage(true);
		this._model?.focus();
		this._lastFindResult = undefined;
		this._hasFoundMatch = false;
		consoleObservableLogger.debug(`hide(): this._hasFoundMatch → ${this._hasFoundMatch}`);
	}

	find(previous: boolean): void {
		const value = this.inputValue;
		if (value && this._model) {
			consoleObservableLogger.debug(`>>> Entering find(previous=${previous})`);
			this._model.findInPage(value, {
				forward: !previous,
				recompute: false,
				matchCase: this._getCaseSensitiveValue()
			});
		}
	}

	findFirst(): void {
		const value = this.inputValue;
		if (value && this._model) {
			consoleObservableLogger.debug('>>> Entering findFirst()');
			this._model.findInPage(value, {
				forward: true,
				recompute: true,
				matchCase: this._getCaseSensitiveValue()
			});
		}
	}

	clear(): void {
		if (this._model) {
			consoleObservableLogger.debug('>>> Entering clear()');
			this._model.stopFindInPage(false);
			this._lastFindResult = undefined;
			this._hasFoundMatch = false;
			consoleObservableLogger.debug(`clear(): this._hasFoundMatch → ${this._hasFoundMatch}`);
			consoleObservableLogger.debug(`clear(): this._lastFindResult → ${this._lastFindResult}`);
		}
	}

	protected _onInputChanged(): boolean {
		if (this.inputValue) {
			consoleObservableLogger.debug('>>> Entering _onInputChanged()');
			consoleObservableLogger.debug('<<< Exiting _onInputChanged()');
			this.findFirst();
		} else if (this._model) {
			this.clear();
		}
		consoleObservableLogger.info(`_onInputChanged()=: find operation took ${Date.now() - startTime} ms`);
		return false;
	}

	protected async _getResultCount(): Promise<{ resultIndex: number; resultCount: number } | undefined> {
		consoleObservableLogger.debug('>>> Entering _getResultCount()');
		consoleObservableLogger.debug('<<< Exiting _getResultCount()');
		return this._lastFindResult;
	}

	protected _onFocusTrackerFocus(): void {
		consoleObservableLogger.debug('>>> Entering _onFocusTrackerFocus()');
		this._findWidgetFocused.set(true);
		consoleObservableLogger.debug('<<< Exiting _onFocusTrackerFocus()');
	}

	protected _onFocusTrackerBlur(): void {
		consoleObservableLogger.debug('>>> Entering _onFocusTrackerBlur()');
		this._findWidgetFocused.reset();
		consoleObservableLogger.debug('<<< Exiting _onFocusTrackerBlur()');
	}

	protected _onFindInputFocusTrackerFocus(): void {
		consoleObservableLogger.debug('>>> Entering _onFindInputFocusTrackerFocus()');
		// No-op
		consoleObservableLogger.debug('<<< Exiting _onFindInputFocusTrackerFocus()');
	}

	protected _onFindInputFocusTrackerBlur(): void {
		consoleObservableLogger.debug('>>> Entering _onFindInputFocusTrackerBlur()');
		// No-op
		consoleObservableLogger.debug('<<< Exiting _onFindInputFocusTrackerBlur()');
	}
}

/**
 * Browser editor contribution that manages the find-in-page widget.
 *
 * Creates a container just below the toolbar and lazily instantiates the
 * {@link BrowserFindWidget}.  When the find widget's height changes the
 * browser container is re-laid-out so that the web-contents view stays in
 * sync.
 */
export class BrowserEditorFindContribution extends BrowserEditorContribution {
	private readonly _findWidgetContainer: HTMLElement;
	private readonly _findWidget: Lazy<BrowserFindWidget>;

	constructor(
		editor: BrowserEditor,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super(editor);
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},instantiationService=${instantiationService})`);

		this._findWidgetContainer = $('.browser-find-widget-wrapper');

		this._findWidget = new Lazy(() => {
			const findWidget = this.instantiationService.createInstance(
				BrowserFindWidget,
				this._findWidgetContainer
			);
			if (editor.model) {
				consoleObservableLogger.debug(`constructor(editor=${editor},instantiationService=${instantiationService}): findWidget → ${findWidget}`);
				findWidget.setModel(editor.model);
			}
			findWidget.onDidChangeHeight(() => {
				editor.layoutBrowserContainer();
			});
			return findWidget;
		});
		this._register(toDisposable(() => this._findWidget.rawValue?.dispose()));
		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},instantiationService=${instantiationService})`);
	}

	/**
	 * The container element to insert below the toolbar.
	 */
	override get widgets(): readonly IBrowserEditorWidget[] {
		return [{ location: BrowserWidgetLocation.Toolbar, element: this._findWidgetContainer, order: 0 }];
	}

	protected override onModelAttached(model: IBrowserViewModel, _store: DisposableStore): void {
		consoleObservableLogger.debug(`>>> Entering onModelAttached(model=${model},_store=${_store})`);
		this._findWidget.rawValue?.setModel(model);
		consoleObservableLogger.debug(`<<< Exiting onModelAttached(model=${model},_store=${_store})`);
	}

	override onModelDetached(): void {
		consoleObservableLogger.debug('>>> Entering onModelDetached()');
		this._findWidget.rawValue?.setModel(undefined);
		this._findWidget.rawValue?.hide();
		consoleObservableLogger.debug('<<< Exiting onModelDetached()');
	}

	override onPaneResized(width: number): void {
		consoleObservableLogger.debug(`>>> Entering onPaneResized(width=${width})`);
		this._findWidget.rawValue?.layout(width);
		consoleObservableLogger.debug(`<<< Exiting onPaneResized(width=${width})`);
	}

	/**
	 * Show the find widget, optionally pre-populated with selected text from the browser view
	 */
	async showFind(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering showFind()');
		const selectedText = (await this.editor.model?.getSelectedText())?.trim();
		consoleObservableLogger.debug(`showFind(): selectedText → ${selectedText}`);
		const textToReveal = selectedText && !/[\r\n]/.test(selectedText) ? selectedText : undefined;
		consoleObservableLogger.debug(`showFind(): textToReveal → ${textToReveal}`);
		this._findWidget.value.reveal(textToReveal);
		this._findWidget.value.layout(this._findWidgetContainer.clientWidth);
		consoleObservableLogger.debug('<<< Exiting showFind()');
	}

	/**
	 * Hide the find widget
	 */
	hideFind(): void {
		consoleObservableLogger.debug('>>> Entering hideFind()');
		this._findWidget.rawValue?.hide();
		consoleObservableLogger.debug('<<< Exiting hideFind()');
	}

	/**
	 * Find the next match
	 */
	findNext(): void {
		consoleObservableLogger.debug('>>> Entering findNext()');
		this._findWidget.rawValue?.find(false);
		consoleObservableLogger.debug('<<< Exiting findNext()');
	}

	/**
	 * Find the previous match
	 */
	findPrevious(): void {
		consoleObservableLogger.debug('>>> Entering findPrevious()');
		this._findWidget.rawValue?.find(true);
		consoleObservableLogger.debug('<<< Exiting findPrevious()');
	}
}

BrowserEditor.registerContribution(BrowserEditorFindContribution);

// -- Actions ----------------------------------------------------------------

class ShowBrowserFindAction extends Action2 {
	static readonly ID = BrowserViewCommandId.ShowFind;

	constructor() {
		super({
			id: ShowBrowserFindAction.ID,
			title: localize2('browser.showFindAction', 'Find in Page'),
			category: BrowserActionCategory,
			icon: Codicon.search,
			f1: true,
			precondition: ContextKeyExpr.and(BROWSER_EDITOR_ACTIVE, CONTEXT_BROWSER_HAS_URL, CONTEXT_BROWSER_HAS_ERROR.negate()),
			menu: {
				id: MenuId.BrowserActionsToolbar,
				group: BrowserActionGroup.Tools,
				order: 0,
				isHiddenByDefault: true,
			},
			keybinding: {
				weight: KeybindingWeight.EditorContrib,
				primary: KeyMod.CtrlCmd | KeyCode.KeyF
			}
		});
	}

	run(accessor: ServicesAccessor, browserEditor = accessor.get(IEditorService).activeEditorPane): void {
		if (browserEditor instanceof BrowserEditor) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},browserEditor=${browserEditor})`);
			void browserEditor.getContribution(BrowserEditorFindContribution)?.showFind();
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},browserEditor=${browserEditor})`);
		}
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
	}
}

class HideBrowserFindAction extends Action2 {
	static readonly ID = BrowserViewCommandId.HideFind;

	constructor() {
		super({
			id: HideBrowserFindAction.ID,
			title: localize2('browser.hideFindAction', 'Close Find Widget'),
			category: BrowserActionCategory,
			f1: false,
			precondition: ContextKeyExpr.and(BROWSER_EDITOR_ACTIVE, CONTEXT_BROWSER_FIND_WIDGET_VISIBLE),
			keybinding: {
				weight: KeybindingWeight.EditorContrib + 5,
				primary: KeyCode.Escape
			}
		});
	}

	run(accessor: ServicesAccessor): void {
		const browserEditor = accessor.get(IEditorService).activeEditorPane;
		if (browserEditor instanceof BrowserEditor) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			browserEditor.getContribution(BrowserEditorFindContribution)?.hideFind();
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
		}
	}
}

class BrowserFindNextAction extends Action2 {
	static readonly ID = BrowserViewCommandId.FindNext;

	constructor() {
		super({
			id: BrowserFindNextAction.ID,
			title: localize2('browser.findNextAction', 'Find Next'),
			category: BrowserActionCategory,
			f1: false,
			precondition: BROWSER_EDITOR_ACTIVE,
			keybinding: [{
				when: CONTEXT_BROWSER_FIND_WIDGET_FOCUSED,
				weight: KeybindingWeight.EditorContrib,
				primary: KeyCode.Enter
			}, {
				when: CONTEXT_BROWSER_FIND_WIDGET_VISIBLE,
				weight: KeybindingWeight.EditorContrib,
				primary: KeyCode.F3,
				mac: { primary: KeyMod.CtrlCmd | KeyCode.KeyG }
			}]
		});
	}

	run(accessor: ServicesAccessor): void {
		const browserEditor = accessor.get(IEditorService).activeEditorPane;
		if (browserEditor instanceof BrowserEditor) {
			browserEditor.getContribution(BrowserEditorFindContribution)?.findNext();
		}
		consoleObservableLogger.debug(`run(accessor=${accessor}): browserEditor → ${browserEditor}`);
	}
}

class BrowserFindPreviousAction extends Action2 {
	static readonly ID = BrowserViewCommandId.FindPrevious;

	constructor() {
		super({
			id: BrowserFindPreviousAction.ID,
			title: localize2('browser.findPreviousAction', 'Find Previous'),
			category: BrowserActionCategory,
			f1: false,
			precondition: BROWSER_EDITOR_ACTIVE,
			keybinding: [{
				when: CONTEXT_BROWSER_FIND_WIDGET_FOCUSED,
				weight: KeybindingWeight.EditorContrib,
				primary: KeyMod.Shift | KeyCode.Enter
			}, {
				when: CONTEXT_BROWSER_FIND_WIDGET_VISIBLE,
				weight: KeybindingWeight.EditorContrib,
				primary: KeyMod.Shift | KeyCode.F3,
				mac: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyG }
			}]
		});
	}

	run(accessor: ServicesAccessor): void {
		const browserEditor = accessor.get(IEditorService).activeEditorPane;
		if (browserEditor instanceof BrowserEditor) {
			browserEditor.getContribution(BrowserEditorFindContribution)?.findPrevious();
		}
	}
}

registerAction2(ShowBrowserFindAction);
registerAction2(HideBrowserFindAction);
registerAction2(BrowserFindNextAction);
registerAction2(BrowserFindPreviousAction);
