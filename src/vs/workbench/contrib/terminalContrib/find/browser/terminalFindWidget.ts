/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { SimpleFindWidget } from '../../../codeEditor/browser/find/simpleFindWidget.js';
import { IContextMenuService, IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { IContextKeyService, IContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { IDetachedTerminalInstance, ITerminalInstance, IXtermTerminal, XtermTerminalConstants } from '../../../terminal/browser/terminal.js';
import { TerminalContextKeys } from '../../../terminal/common/terminalContextKey.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { Event } from '../../../../../base/common/event.js';
import type { ISearchOptions } from '@xterm/addon-search';
consoleObservableLogger = new ConsoleObservableLogger();
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { TerminalFindCommandId } from '../common/terminal.find.js';
import { TerminalClipboardContribution } from '../../clipboard/browser/terminal.clipboard.contribution.js';
import { StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { createTextInputActions } from '../../../../browser/actions/textInputActions.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';

const TERMINAL_FIND_WIDGET_INITIAL_WIDTH = 419;

export class TerminalFindWidget extends SimpleFindWidget {
	private _findInputFocused: IContextKey<boolean>;
	private _findWidgetFocused: IContextKey<boolean>;
	private _findWidgetVisible: IContextKey<boolean>;

	private _overrideCopyOnSelectionDisposable = this._register(new MutableDisposable());
	private _selectionDisposable = this._register(new MutableDisposable());

	constructor(
		private _instance: ITerminalInstance | IDetachedTerminalInstance,
		@IClipboardService clipboardService: IClipboardService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IContextViewService contextViewService: IContextViewService,
		@IHoverService hoverService: IHoverService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IThemeService themeService: IThemeService,
		@ILogService logService: ILogService,
		@IAccessibilityService accessibilityService: IAccessibilityService
	) {
		super({
			showCommonFindToggles: true,
			checkImeCompletionState: true,
			showResultCount: true,
			initialWidth: TERMINAL_FIND_WIDGET_INITIAL_WIDTH,
			enableSash: true,
			appendCaseSensitiveActionId: TerminalFindCommandId.ToggleFindCaseSensitive,
			appendRegexActionId: TerminalFindCommandId.ToggleFindRegex,
			appendWholeWordsActionId: TerminalFindCommandId.ToggleFindWholeWord,
			previousMatchActionId: TerminalFindCommandId.FindPrevious,
			nextMatchActionId: TerminalFindCommandId.FindNext,
			closeWidgetActionId: TerminalFindCommandId.FindHide,
			type: 'Terminal',
			matchesLimit: XtermTerminalConstants.SearchHighlightLimit
		}, contextViewService, contextKeyService, hoverService, keybindingService, configurationService, accessibilityService);

		this._register(this.state.onFindReplaceStateChange(() => {
			this.show();
		}));
		this._findInputFocused = TerminalContextKeys.findInputFocus.bindTo(contextKeyService);
		this._findWidgetFocused = TerminalContextKeys.findFocus.bindTo(contextKeyService);
		this._findWidgetVisible = TerminalContextKeys.findVisible.bindTo(contextKeyService);
		const innerDom = this.getDomNode().firstChild;
		if (innerDom) {
			consoleObservableLogger.debug(`constructor(_instance=${_instance},clipboardService=${clipboardService},configurationService=${configurationService},contextKeyService=${contextKeyService},contextMenuService=${contextMenuService},contextViewService=${contextViewService},hoverService=${hoverService},keybindingService=${keybindingService},themeService=${themeService},logService=${logService},accessibilityService=${accessibilityService}): innerDom → ${innerDom}`);
			this._register(dom.addDisposableListener(innerDom, 'mousedown', (event) => {
				event.stopPropagation();
			}));
			this._register(dom.addDisposableListener(innerDom, 'contextmenu', (event) => {
				event.stopPropagation();
			}));
		}
		const findInputDomNode = this.getFindInputDomNode();
		consoleObservableLogger.debug(`constructor(_instance=${_instance},clipboardService=${clipboardService},configurationService=${configurationService},contextKeyService=${contextKeyService},contextMenuService=${contextMenuService},contextViewService=${contextViewService},hoverService=${hoverService},keybindingService=${keybindingService},themeService=${themeService},logService=${logService},accessibilityService=${accessibilityService}): findInputDomNode → ${findInputDomNode}`);
		this._register(dom.addDisposableListener(findInputDomNode, 'contextmenu', (event) => {
			const targetWindow = dom.getWindow(findInputDomNode);
			consoleObservableLogger.debug(`constructor(_instance=${_instance},clipboardService=${clipboardService},configurationService=${configurationService},contextKeyService=${contextKeyService},contextMenuService=${contextMenuService},contextViewService=${contextViewService},hoverService=${hoverService},keybindingService=${keybindingService},themeService=${themeService},logService=${logService},accessibilityService=${accessibilityService}): targetWindow → ${targetWindow}`);
			const standardEvent = new StandardMouseEvent(targetWindow, event);
			consoleObservableLogger.debug(`constructor(_instance=${_instance},clipboardService=${clipboardService},configurationService=${configurationService},contextKeyService=${contextKeyService},contextMenuService=${contextMenuService},contextViewService=${contextViewService},hoverService=${hoverService},keybindingService=${keybindingService},themeService=${themeService},logService=${logService},accessibilityService=${accessibilityService}): standardEvent → ${standardEvent}`);
			const actions = createTextInputActions(clipboardService, logService);

			contextMenuService.showContextMenu({
				getAnchor: () => standardEvent,
				getActions: () => actions,
				getActionsContext: () => event.target,
			});
			event.stopPropagation();
			consoleObservableLogger.debug(`constructor(_instance=${_instance},clipboardService=${clipboardService},configurationService=${configurationService},contextKeyService=${contextKeyService},contextMenuService=${contextMenuService},contextViewService=${contextViewService},hoverService=${hoverService},keybindingService=${keybindingService},themeService=${themeService},logService=${logService},accessibilityService=${accessibilityService}): actions → ${actions}`);
		}));
		this._register(themeService.onDidColorThemeChange(() => {
			if (this.isVisible()) {
				this.find(true, true);
			}
		}));
		this._register(configurationService.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('workbench.colorCustomizations') && this.isVisible()) {
				this.find(true, true);
			}
		}));

		this._setupSearchEventListeners();
		this.updateResultCount();
	}

	private _setupSearchEventListeners(): void {
		const xterm = this._instance.xterm;
		if (!xterm) {
			consoleObservableLogger.debug('>>> Entering _setupSearchEventListeners()');
			consoleObservableLogger.debug('<<< Exiting _setupSearchEventListeners()');
			return;
		}

		// Disable copy-on-selection during search to prevent search result from overriding clipboard
		this._register(xterm.onBeforeSearch(() => {
			this._overrideCopyOnSelectionDisposable.clear();
			this._overrideCopyOnSelectionDisposable.value = TerminalClipboardContribution.get(this._instance)?.overrideCopyOnSelection(false);
		}));

		// Re-enable copy-on-selection after search completes
		this._register(xterm.onAfterSearch(() => {
			this._overrideCopyOnSelectionDisposable.clear();
		}));
	}

	find(previous: boolean, update?: boolean) {
		consoleObservableLogger.debug(`>>> Entering find(previous=${previous},update=${update})`);
		const xterm = this._instance.xterm;
		if (!xterm) {
			return;
		}
		if (previous) {
			this._findPreviousWithEvent(xterm, this.inputValue, { regex: this._getRegexValue(), wholeWord: this._getWholeWordValue(), caseSensitive: this._getCaseSensitiveValue(), incremental: update });
		} else {
			this._findNextWithEvent(xterm, this.inputValue, { regex: this._getRegexValue(), wholeWord: this._getWholeWordValue(), caseSensitive: this._getCaseSensitiveValue() });
		}
		consoleObservableLogger.debug(`<<< Exiting find(previous=${previous},update=${update})`);
	}

	override reveal(): void {
		const initialInput = this._instance.hasSelection() && !this._instance.selection!.includes('\n') ? this._instance.selection : undefined;
		consoleObservableLogger.debug(`reveal(): initialInput → ${initialInput}`);
		const inputValue = initialInput ?? this.inputValue;
		const xterm = this._instance.xterm;
		if (xterm && inputValue && inputValue !== '') {
			consoleObservableLogger.debug('>>> Entering reveal()');
			// trigger highlight all matches
			this._findPreviousWithEvent(xterm, inputValue, { incremental: true, regex: this._getRegexValue(), wholeWord: this._getWholeWordValue(), caseSensitive: this._getCaseSensitiveValue() }).then(foundMatch => {
				this.updateButtons(foundMatch);
				this._register(Event.once(xterm.onDidChangeSelection)(() => xterm.clearActiveSearchDecoration()));
			consoleObservableLogger.debug('<<< Exiting reveal()');
			});
		}
		this.updateButtons(false);

		super.reveal(inputValue);
		this._findWidgetVisible.set(true);
	}

	override show() {
		consoleObservableLogger.debug('>>> Entering show()');
		const initialInput = this._instance.hasSelection() && !this._instance.selection!.includes('\n') ? this._instance.selection : undefined;
		super.show(initialInput);
		consoleObservableLogger.debug(`show(): initialInput → ${initialInput}`);
		this._findWidgetVisible.set(true);
		consoleObservableLogger.debug('<<< Exiting show()');
	}

	override hide() {
		consoleObservableLogger.debug('>>> Entering hide()');
		super.hide();
		this._overrideCopyOnSelectionDisposable.clear();
		this._findWidgetVisible.reset();
		this._instance.focus(true);
		this._instance.xterm?.clearSearchDecorations();
		consoleObservableLogger.debug('<<< Exiting hide()');
	}

	protected async _getResultCount(): Promise<{ resultIndex: number; resultCount: number } | undefined> {
		consoleObservableLogger.debug('>>> Entering _getResultCount()');
		consoleObservableLogger.debug('<<< Exiting _getResultCount()');
		return this._instance.xterm?.findResult;
	}

	protected _onInputChanged() {
		consoleObservableLogger.debug('>>> Entering _onInputChanged()');
		// Ignore input changes for now
		const xterm = this._instance.xterm;
		if (xterm) {
			this._findPreviousWithEvent(xterm, this.inputValue, { regex: this._getRegexValue(), wholeWord: this._getWholeWordValue(), caseSensitive: this._getCaseSensitiveValue(), incremental: true }).then(foundMatch => {
				this.updateButtons(foundMatch);
			});
		}
		consoleObservableLogger.debug('<<< Exiting _onInputChanged()');
		return false;
	}

	protected _onFocusTrackerFocus() {
		consoleObservableLogger.debug('>>> Entering _onFocusTrackerFocus()');
		this._overrideCopyOnSelectionDisposable.clear();
		this._overrideCopyOnSelectionDisposable.value = TerminalClipboardContribution.get(this._instance)?.overrideCopyOnSelection(false);
		this._findWidgetFocused.set(true);
		consoleObservableLogger.debug('<<< Exiting _onFocusTrackerFocus()');
	}

	protected _onFocusTrackerBlur() {
		consoleObservableLogger.debug('>>> Entering _onFocusTrackerBlur()');
		this._overrideCopyOnSelectionDisposable.clear();
		this._instance.xterm?.clearActiveSearchDecoration();
		this._findWidgetFocused.reset();
		consoleObservableLogger.debug('<<< Exiting _onFocusTrackerBlur()');
	}

	protected _onFindInputFocusTrackerFocus() {
		consoleObservableLogger.debug('>>> Entering _onFindInputFocusTrackerFocus()');
		this._findInputFocused.set(true);
		consoleObservableLogger.debug('<<< Exiting _onFindInputFocusTrackerFocus()');
	}

	protected _onFindInputFocusTrackerBlur() {
		consoleObservableLogger.debug('>>> Entering _onFindInputFocusTrackerBlur()');
		this._findInputFocused.reset();
		consoleObservableLogger.debug('<<< Exiting _onFindInputFocusTrackerBlur()');
	}

	findFirst() {
		consoleObservableLogger.debug('>>> Entering findFirst()');
		const instance = this._instance;
		if (instance.hasSelection()) {
			instance.clearSelection();
		}
		const xterm = instance.xterm;
		if (xterm) {
			this._findPreviousWithEvent(xterm, this.inputValue, { regex: this._getRegexValue(), wholeWord: this._getWholeWordValue(), caseSensitive: this._getCaseSensitiveValue() });
			consoleObservableLogger.debug('<<< Exiting findFirst()');
		}
	}

	private _registerSelectionChangeListener(xterm: IXtermTerminal): void {
		consoleObservableLogger.debug(`>>> Entering _registerSelectionChangeListener(xterm=${xterm})`);
		this._selectionDisposable.value = Event.once(xterm.onDidChangeSelection)(() => xterm.clearActiveSearchDecoration());
		consoleObservableLogger.debug(`<<< Exiting _registerSelectionChangeListener(xterm=${xterm})`);
	}

	private async _findNextWithEvent(xterm: IXtermTerminal, term: string, options: ISearchOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering _findNextWithEvent(xterm=${xterm},term=${term},options=${options})`);
		const foundMatch = await xterm.findNext(term, options);
		consoleObservableLogger.debug(`_findNextWithEvent(xterm=${xterm},term=${term},options=${options}): foundMatch → ${foundMatch}`);
		this._registerSelectionChangeListener(xterm);
		consoleObservableLogger.debug(`<<< Exiting _findNextWithEvent(xterm=${xterm},term=${term},options=${options})`);
		return foundMatch;
	}

	private async _findPreviousWithEvent(xterm: IXtermTerminal, term: string, options: ISearchOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering _findPreviousWithEvent(xterm=${xterm},term=${term},options=${options})`);
		const foundMatch = await xterm.findPrevious(term, options);
		consoleObservableLogger.debug(`_findPreviousWithEvent(xterm=${xterm},term=${term},options=${options}): foundMatch → ${foundMatch}`);
		this._registerSelectionChangeListener(xterm);
		consoleObservableLogger.debug(`<<< Exiting _findPreviousWithEvent(xterm=${xterm},term=${term},options=${options})`);
		return foundMatch;
	}
}
