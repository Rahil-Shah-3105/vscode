/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/inlineChatEditorAffordance.css';
import { IDimension } from '../../../../base/browser/dom.js';
import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { ContentWidgetPositionPreference, ICodeEditor, IContentWidget, IContentWidgetPosition } from '../../../../editor/browser/editorBrowser.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { Selection, SelectionDirection } from '../../../../editor/common/core/selection.js';
import { computeIndentLevel } from '../../../../editor/common/model/utils.js';
import { autorun, IObservable } from '../../../../base/common/observable.js';
import { MenuId, MenuItemAction } from '../../../../platform/actions/common/actions.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { quickFixCommandId } from '../../../../editor/contrib/codeAction/browser/codeAction.js';
import { CodeActionController } from '../../../../editor/contrib/codeAction/browser/codeActionController.js';
import { IAction } from '../../../../base/common/actions.js';
import { MenuEntryActionViewItem } from '../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IAccessibilityService } from '../../../../platform/accessibility/common/accessibility.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ACTION_START, ACTION_ASK_IN_CHAT } from '../common/inlineChat.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';

class QuickFixActionViewItem extends MenuEntryActionViewItem {

	readonly #lightBulbStore = this._store.add(new MutableDisposable<DisposableStore>());
	#currentTitle: string | undefined;
	readonly #editor: ICodeEditor;

	constructor(
		action: MenuItemAction,
		editor: ICodeEditor,
		@IKeybindingService keybindingService: IKeybindingService,
		@INotificationService notificationService: INotificationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IThemeService themeService: IThemeService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IAccessibilityService accessibilityService: IAccessibilityService,
		@ICommandService commandService: ICommandService
	) {
		const wrappedAction = new class extends MenuItemAction {
			constructor() {
				super(action.item, action.alt?.item, {}, action.hideActions, action.menuKeybinding, contextKeyService, commandService);
				consoleObservableLogger.debug('<<< Exiting constructor()');
			}

			elementGetter: () => HTMLElement | undefined = () => undefined;

			override async run(...args: unknown[]): Promise<void> {
				const controller = CodeActionController.get(editor);
				consoleObservableLogger.debug(`run(args=${args}): controller → ${controller}`);
				const info = controller?.lightBulbState.get();
				consoleObservableLogger.debug(`run(args=${args}): info → ${info}`);
				const element = this.elementGetter();
				consoleObservableLogger.debug(`run(args=${args}): element → ${element}`);
				if (controller && info && element) {
					consoleObservableLogger.debug(`>>> Entering run(args=${args})`);
					const { bottom, left } = element.getBoundingClientRect();
					await controller.showCodeActions(info.trigger, info.actions, { x: left, y: bottom });
					consoleObservableLogger.debug(`<<< Exiting run(args=${args})`);
				}
			}
		};

		super(wrappedAction, { draggable: false }, keybindingService, notificationService, contextKeyService, themeService, contextMenuService, accessibilityService);

		this.#editor = editor;
		wrappedAction.elementGetter = () => this.element;
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override render(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
		super.render(container);
		this.#updateFromLightBulb();
		consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
	}

	protected override getTooltip(): string {
		consoleObservableLogger.debug('>>> Entering getTooltip()');
		consoleObservableLogger.debug('<<< Exiting getTooltip()');
		return this.#currentTitle ?? super.getTooltip();
	}

	#updateFromLightBulb(): void {
		const controller = CodeActionController.get(this.#editor);
		consoleObservableLogger.debug(`updateFromLightBulb(): controller → ${controller}`);
		consoleObservableLogger.debug('>>> Entering updateFromLightBulb()');
		if (!controller) {
			return;
		}

		const store = new DisposableStore();
		consoleObservableLogger.debug(`updateFromLightBulb(): store → ${store}`);
		this.#lightBulbStore.value = store;

		store.add(autorun(reader => {
			const info = controller.lightBulbState.read(reader);
			consoleObservableLogger.debug(`updateFromLightBulb(): info → ${info}`);
			if (this.label) {
				// Update icon
				const icon = info?.icon ?? Codicon.lightBulb;
				const iconClasses = ThemeIcon.asClassNameArray(icon);
				consoleObservableLogger.debug(`updateFromLightBulb(): iconClasses → ${iconClasses}`);
				this.label.className = '';
				this.label.classList.add('codicon', 'action-label', ...iconClasses);
			}

			// Update tooltip
			this.#currentTitle = info?.title;
			this.updateTooltip();
			consoleObservableLogger.debug('<<< Exiting updateFromLightBulb()');
		}));
	}
}

class LabelWithKeybindingActionViewItem extends MenuEntryActionViewItem {

	readonly #kbLabel: string | undefined;

	constructor(
		action: MenuItemAction,
		@IKeybindingService keybindingService: IKeybindingService,
		@INotificationService notificationService: INotificationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IThemeService themeService: IThemeService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IAccessibilityService accessibilityService: IAccessibilityService
	) {
		super(action, { draggable: false }, keybindingService, notificationService, contextKeyService, themeService, contextMenuService, accessibilityService);
		consoleObservableLogger.debug(`>>> Entering constructor(action=${action},keybindingService=${keybindingService},notificationService=${notificationService},contextKeyService=${contextKeyService},themeService=${themeService},contextMenuService=${contextMenuService},accessibilityService=${accessibilityService})`);
		this.options.label = true;
		this.options.icon = false;
		this.#kbLabel = keybindingService.lookupKeybinding(action.id)?.getLabel() ?? undefined;
		consoleObservableLogger.debug(`<<< Exiting constructor(action=${action},keybindingService=${keybindingService},notificationService=${notificationService},contextKeyService=${contextKeyService},themeService=${themeService},contextMenuService=${contextMenuService},accessibilityService=${accessibilityService})`);
	}

	protected override updateLabel(): void {
		if (this.label) {
			consoleObservableLogger.debug('>>> Entering updateLabel()');
			dom.reset(this.label,
				this.action.label,
				...(this.#kbLabel ? [dom.$('span.inline-chat-keybinding', undefined, this.#kbLabel)] : [])
			);
			consoleObservableLogger.debug('<<< Exiting updateLabel()');
		}
	}
}

/**
 * Content widget that shows a small sparkle icon at the cursor position.
 * When clicked, it shows the overlay widget for inline chat.
 */
export class InlineChatAffordanceWidget extends Disposable implements IContentWidget {

	static #idPool = 0;

	readonly #id = `inline-chat-content-widget-${InlineChatAffordanceWidget.#idPool++}`;
	readonly #domNode: HTMLElement;
	#position: IContentWidgetPosition | null = null;
	#isVisible = false;

	readonly #onDidRunAction = this._store.add(new Emitter<string>());
	readonly onDidRunAction: Event<string> = this.#onDidRunAction.event;

	readonly allowEditorOverflow = true;
	readonly suppressMouseDown = false;

	readonly #editor: ICodeEditor;

	constructor(
		editor: ICodeEditor,
		selection: IObservable<Selection | undefined>,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();

		this.#editor = editor;

		// Create the widget DOM
		this.#domNode = dom.$('.inline-chat-content-widget');

		// Create toolbar with the inline chat start action
		const toolbar = this._store.add(instantiationService.createInstance(MenuWorkbenchToolBar, this.#domNode, MenuId.InlineChatEditorAffordance, {
			telemetrySource: 'inlineChatEditorAffordance',
			hiddenItemStrategy: HiddenItemStrategy.Ignore,
			menuOptions: { renderShortTitle: true },
			toolbarOptions: { primaryGroup: () => true, useSeparatorsInPrimaryActions: true },
			actionViewItemProvider: (action: IAction) => {
				if (action instanceof MenuItemAction && action.id === quickFixCommandId) {
					return instantiationService.createInstance(QuickFixActionViewItem, action, this.#editor);
				}
				if (action instanceof MenuItemAction && (action.id === ACTION_START || action.id === ACTION_ASK_IN_CHAT || action.id === 'inlineChat.fixDiagnostics')) {
					return instantiationService.createInstance(LabelWithKeybindingActionViewItem, action);
				}
				return undefined;
			}
		}));
		this._store.add(toolbar.actionRunner.onDidRun((e) => {
			consoleObservableLogger.debug(`constructor(editor=${editor},selection=${selection},instantiationService=${instantiationService}): toolbar → ${toolbar}`);
			this.#onDidRunAction.fire(e.action.id);
			this.#hide();
		}));

		this._store.add(autorun(r => {
			const sel = selection.read(r);
			if (sel) {
				this.#show(sel);
			} else {
				this.#hide();
			}
		}));

		this._store.add(this.#editor.onDidScrollChange(() => {
			const sel = selection.get();
			consoleObservableLogger.debug(`constructor(editor=${editor},selection=${selection},instantiationService=${instantiationService}): sel → ${sel}`);
			if (!sel) {
				return;
			}
			const isInViewport = this.#isPositionInViewport();
			consoleObservableLogger.debug(`constructor(editor=${editor},selection=${selection},instantiationService=${instantiationService}): isInViewport → ${isInViewport}`);
			if (isInViewport && !this.#isVisible) {
				this.#show(sel);
			} else if (!isInViewport && this.#isVisible) {
				this.#hide();
			}
		}));
	}

	#show(selection: Selection): void {

		if (selection.isEmpty()) {
			consoleObservableLogger.debug(`>>> Entering show(selection=${selection})`);
			consoleObservableLogger.debug(`<<< Exiting show(selection=${selection})`);
			this.#showAtLineStart(selection.getPosition().lineNumber);
		} else {
			this.#showAtSelection(selection);
		}

		if (this.#isVisible) {
			this.#editor.layoutContentWidget(this);
		} else {
			this.#editor.addContentWidget(this);
			this.#isVisible = true;
		}
	}

	#showAtSelection(selection: Selection): void {
		consoleObservableLogger.debug(`>>> Entering showAtSelection(selection=${selection})`);
		const cursorPosition = selection.getPosition();
		consoleObservableLogger.debug(`showAtSelection(selection=${selection}): cursorPosition → ${cursorPosition}`);
		const direction = selection.getDirection();
		consoleObservableLogger.debug(`showAtSelection(selection=${selection}): direction → ${direction}`);

		const preference = direction === SelectionDirection.RTL
			? ContentWidgetPositionPreference.ABOVE
			: ContentWidgetPositionPreference.BELOW;

		this.#position = {
			position: cursorPosition,
			preference: [preference],
		};
		consoleObservableLogger.debug(`<<< Exiting showAtSelection(selection=${selection})`);
	}

	#showAtLineStart(lineNumber: number): void {
		const model = this.#editor.getModel();
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): model → ${model}`);
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering showAtLineStart(lineNumber=${lineNumber})`);
			consoleObservableLogger.debug(`<<< Exiting showAtLineStart(lineNumber=${lineNumber})`);
			return;
		}

		const tabSize = model.getOptions().tabSize;
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): tabSize → ${tabSize}`);
		const fontInfo = this.#editor.getOptions().get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): fontInfo → ${fontInfo}`);
		const lineContent = model.getLineContent(lineNumber);
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): lineContent → ${lineContent}`);
		const indent = computeIndentLevel(lineContent, tabSize);
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): indent → ${indent}`);
		const lineHasSpace = indent < 0 ? true : fontInfo.spaceWidth * indent > 22;

		let effectiveLineNumber = lineNumber;
		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): effectiveLineNumber → ${effectiveLineNumber}`);

		if (!lineHasSpace) {
			const isLineEmptyOrIndented = (ln: number): boolean => {
				consoleObservableLogger.debug(`>>> Entering isLineEmptyOrIndented(ln=${ln})`);
				const content = model.getLineContent(ln);
				consoleObservableLogger.debug(`isLineEmptyOrIndented(ln=${ln}): content → ${content}`);
				return /^\s*$|^\s+/.test(content);
			};

			const lineCount = model.getLineCount();
			consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): lineCount → ${lineCount}`);
			if (lineNumber > 1 && isLineEmptyOrIndented(lineNumber - 1)) {
				effectiveLineNumber = lineNumber - 1;
			} else if (lineNumber < lineCount && isLineEmptyOrIndented(lineNumber + 1)) {
				effectiveLineNumber = lineNumber + 1;
			}
		}

		const effectiveColumnNumber = /^\S\s*$/.test(model.getLineContent(effectiveLineNumber)) ? 2 : 1;

		consoleObservableLogger.debug(`showAtLineStart(lineNumber=${lineNumber}): effectiveColumnNumber → ${effectiveColumnNumber}`);
		this.#position = {
			position: { lineNumber: effectiveLineNumber, column: effectiveColumnNumber },
			preference: [ContentWidgetPositionPreference.EXACT],
		};
	}

	#isPositionInViewport(): boolean {
		const widgetPosition = this.#position?.position;
		if (!widgetPosition) {
			consoleObservableLogger.debug('>>> Entering isPositionInViewport()');
			consoleObservableLogger.debug('<<< Exiting isPositionInViewport()');
			return false;
		}

		// Check vertical visibility
		const visibleRanges = this.#editor.getVisibleRanges();
		const isLineVisible = visibleRanges.some(range =>
			widgetPosition.lineNumber >= range.startLineNumber && widgetPosition.lineNumber <= range.endLineNumber
		);
		consoleObservableLogger.debug(`isPositionInViewport(): visibleRanges → ${visibleRanges}`);
		if (!isLineVisible) {
			return false;
		}

		// Check horizontal visibility
		const scrolledPos = this.#editor.getScrolledVisiblePosition(widgetPosition);
		if (!scrolledPos) {
			return false;
		}
		const layoutInfo = this.#editor.getOptions().get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`isPositionInViewport(): scrolledPos → ${scrolledPos}`);
		return scrolledPos.left >= 0 && scrolledPos.left <= layoutInfo.width;
	}

	#hide(): void {
		if (this.#isVisible) {
			consoleObservableLogger.debug('>>> Entering hide()');
			this.#isVisible = false;
			this.#editor.removeContentWidget(this);
			consoleObservableLogger.debug('<<< Exiting hide()');
		}
	}

	getId(): string {
		consoleObservableLogger.debug('>>> Entering getId()');
		consoleObservableLogger.debug('<<< Exiting getId()');
		return this.#id;
	}

	getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this.#domNode;
	}

	getPosition(): IContentWidgetPosition | null {
		consoleObservableLogger.debug('>>> Entering getPosition()');
		consoleObservableLogger.debug('<<< Exiting getPosition()');
		return this.#position;
	}

	beforeRender(): IDimension | null {
		consoleObservableLogger.debug('>>> Entering beforeRender()');
		const position = this.#editor.getPosition();
		consoleObservableLogger.debug(`beforeRender(): position → ${position}`);
		const lineHeight = position ? this.#editor.getLineHeightForPosition(position) : this.#editor.getOption(EditorOption.lineHeight);
		consoleObservableLogger.debug(`beforeRender(): lineHeight → ${lineHeight}`);

		this.#domNode.style.setProperty('--vscode-inline-chat-affordance-height', `${lineHeight}px`);

		consoleObservableLogger.debug('<<< Exiting beforeRender()');
		return null;
	}

	override dispose(): void {
		if (this.#isVisible) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this.#editor.removeContentWidget(this);
		}
		super.dispose();
	}
}
