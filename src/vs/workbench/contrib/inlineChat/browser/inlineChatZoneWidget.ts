/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { addDisposableListener, Dimension, $, getWindow } from '../../../../base/browser/dom.js';
import * as aria from '../../../../base/browser/ui/aria/aria.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { renderMarkdown, renderAsPlaintext } from '../../../../base/browser/markdownRenderer.js';
import { DomScrollableElement } from '../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { ActionViewItem } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { ActionRunner, IAction } from '../../../../base/common/actions.js';
import { IMarkdownString, MarkdownString } from '../../../../base/common/htmlContent.js';
import { DisposableStore, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { autorun, observableValue } from '../../../../base/common/observable.js';
import { isEqual } from '../../../../base/common/resources.js';
import { Emitter } from '../../../../base/common/event.js';
import { ScrollbarVisibility } from '../../../../base/common/scrollable.js';
import { assertType } from '../../../../base/common/types.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { StableEditorBottomScrollState } from '../../../../editor/browser/stableEditorScroll.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Range } from '../../../../editor/common/core/range.js';
import { ScrollType } from '../../../../editor/common/editorCommon.js';
import { IOptions, ZoneWidget } from '../../../../editor/contrib/zoneWidget/browser/zoneWidget.js';
import { localize } from '../../../../nls.js';
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { IChatWidgetViewOptions } from '../../chat/browser/chat.js';
import { IChatWidgetLocationOptions } from '../../chat/browser/widget/chatWidget.js';
import { ChatMode } from '../../chat/common/chatModes.js';
import { INotebookEditor } from '../../notebook/browser/notebookBrowser.js';
import { CTX_INLINE_CHAT_OUTER_CURSOR_POSITION, MENU_INLINE_CHAT_SIDE, MENU_INLINE_CHAT_WIDGET_SECONDARY } from '../common/inlineChat.js';
import { EditorBasedInlineChatWidget } from './inlineChatWidget.js';
import { ChatAgentLocation } from '../../chat/common/constants.js';
import { ChatContextKeys } from '../../chat/common/actions/chatContextKeys.js';

// a "creative" way of adding custom UI into the chat input part
// without knowing/modifying its dom-structure
class StatusPlaceholder extends Action2 {

	static readonly Id = 'inlineChatWidget.statusPlaceholder';
	static readonly CtxHasStatus = new RawContextKey<boolean>('inlineChatHasStatus', false);

	constructor() {
		super({
			id: StatusPlaceholder.Id,
			title: '',
			precondition: ContextKeyExpr.false(),
			menu: {
				id: MenuId.ChatInput,
				when: ContextKeyExpr.and(ContextKeyExpr.equals(ChatContextKeys.location.key, ChatAgentLocation.EditorInline), StatusPlaceholder.CtxHasStatus),
				group: 'navigation',
				order: Number.MAX_SAFE_INTEGER
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	run() { }
}

registerAction2(StatusPlaceholder);

export class InlineChatZoneWidget extends ZoneWidget {

	static readonly #options: IOptions = {
		showFrame: true,
		frameWidth: 1,
		// frameColor: 'var(--vscode-inlineChat-border)',
		isResizeable: true,
		showArrow: false,
		isAccessible: true,
		className: 'inline-chat-widget',
		keepEditorSelection: true,
		showInHiddenAreas: true,
		ordinal: 50000,
	};

	static readonly #instances = new Set<InlineChatZoneWidget>();
	static readonly #statusDidChange = new Emitter<void>();
	static #factoryRegistration: IDisposable | undefined;

	static #findByDom(element: HTMLElement): InlineChatZoneWidget | undefined {
		const widgetDom = element.closest('.inline-chat-widget');
		consoleObservableLogger.debug(`findByDom(element=${element}): widgetDom → ${widgetDom}`);
		if (widgetDom) {
			consoleObservableLogger.debug(`>>> Entering findByDom(element=${element})`);
			for (const instance of InlineChatZoneWidget.#instances) {
				if (instance.domNode === widgetDom) {
					return instance;
				}
			consoleObservableLogger.debug(`<<< Exiting findByDom(element=${element})`);
			}
		}
		return undefined;
	}

	readonly widget: EditorBasedInlineChatWidget;

	readonly status = observableValue(this, '');

	readonly #ctxCursorPosition: IContextKey<'above' | 'below' | ''>;
	readonly #ctxHasStatus: IContextKey<boolean>;
	#dimension?: Dimension;
	private notebookEditor?: INotebookEditor;

	readonly #logService: ILogService;

	readonly #terminationCard: HTMLElement;
	readonly #terminationMarkdownContainer: HTMLElement;
	readonly #terminationMarkdownMessage: HTMLElement;
	readonly #terminationMarkdownScrollable: DomScrollableElement;
	readonly #terminationToolbar: HTMLElement;
	readonly #terminationStore = new DisposableStore();

	constructor(
		location: IChatWidgetLocationOptions,
		options: IChatWidgetViewOptions | undefined,
		editors: { editor: ICodeEditor; notebookEditor?: INotebookEditor },
		/** @deprecated should go away with inline2 */
		clearDelegate: () => Promise<void>,
		@IInstantiationService instaService: IInstantiationService,
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@ILogService logService: ILogService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super(editors.editor, InlineChatZoneWidget.#options);
		consoleObservableLogger.debug(`>>> Entering constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService})`);
		this.notebookEditor = editors.notebookEditor;

		consoleObservableLogger.debug(`constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService}): this.notebookEditor → ${this.notebookEditor}`);
		this.#logService = logService;

		// Build termination card DOM
		this.#terminationCard = $('div.inline-chat-terminated-card.hidden');

		// Markdown scrollable area
		this.#terminationMarkdownContainer = $('div.markdown-scroll-container');
		this.#terminationMarkdownMessage = $('div.markdown-message');
		this.#terminationMarkdownContainer.appendChild(this.#terminationMarkdownMessage);
		this.#terminationMarkdownScrollable = this._disposables.add(new DomScrollableElement(this.#terminationMarkdownContainer, {
			consumeMouseWheelIfScrollbarIsNeeded: true,
			horizontal: ScrollbarVisibility.Hidden,
			vertical: ScrollbarVisibility.Auto,
		}));
		this.#terminationCard.appendChild(this.#terminationMarkdownScrollable.getDomNode());

		// Toolbar row
		const contentRow = $('div.content-row');
		consoleObservableLogger.debug(`constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService}): contentRow → ${contentRow}`);
		this.#terminationToolbar = $('div.toolbar');
		contentRow.appendChild(this.#terminationToolbar);
		this.#terminationCard.appendChild(contentRow);
		this._disposables.add(this.#terminationStore);

		this.#ctxCursorPosition = CTX_INLINE_CHAT_OUTER_CURSOR_POSITION.bindTo(contextKeyService);
		this.#ctxHasStatus = StatusPlaceholder.CtxHasStatus.bindTo(contextKeyService);

		this._disposables.add(toDisposable(() => {
			this.#ctxCursorPosition.reset();
			this.#ctxHasStatus.reset();
		}));

		this._disposables.add(autorun(r => {
			this.#ctxHasStatus.set(!!this.status.read(r));
		}));

		// Track this instance so the singleton factory can dispatch by DOM containment
		InlineChatZoneWidget.#instances.add(this);
		this._disposables.add(toDisposable(() => {
			InlineChatZoneWidget.#instances.delete(this);
			if (InlineChatZoneWidget.#instances.size === 0) {
				InlineChatZoneWidget.#factoryRegistration?.dispose();
				InlineChatZoneWidget.#factoryRegistration = undefined;
			}
		}));
		this._disposables.add(autorun(r => {
			this.status.read(r);
			InlineChatZoneWidget.#statusDidChange.fire();
		}));

		// Register a single factory for the status placeholder action. Multiple zone widget
		// instances can coexist (one per editor) so the factory uses DOM containment to find
		// the owning widget and observe its status.
		if (!InlineChatZoneWidget.#factoryRegistration) {
			InlineChatZoneWidget.#factoryRegistration = actionViewItemService.register(MenuId.ChatInput, StatusPlaceholder.Id, (action, options) => {
				const item = new class extends ActionViewItem {
					override render(container: HTMLElement): void {
						super.render(container);
						container.classList.add('status-placeholder');
						// Defer the DOM-based widget lookup to the next animation frame
						// because actionbar calls render() before appending the element
						// to the DOM, so closest() would fail during render().
						const targetWindow = getWindow(container);
						consoleObservableLogger.debug(`render(container=${container}): targetWindow → ${targetWindow}`);
						let handle = targetWindow.requestAnimationFrame(() => {
							consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
							handle = 0;
							const widget = InlineChatZoneWidget.#findByDom(container);
							consoleObservableLogger.debug(`render(container=${container}): widget → ${widget}`);
							if (widget) {
								this._store.add(autorun(r => {
									const value = widget.status.read(r) ?? '';
									this.action.label = value;
									this.updateLabel();
								}));
							consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
							}
						});
						this._store.add(toDisposable(() => {
							if (handle) {
								targetWindow.cancelAnimationFrame(handle);
							}
						}));
					}
				}(undefined, action, { ...options, icon: false, label: true });
				return item;
			}, InlineChatZoneWidget.#statusDidChange.event);
		}

		this.widget = instaService.createInstance(EditorBasedInlineChatWidget, location, this.editor, {
			secondaryMenuId: MENU_INLINE_CHAT_WIDGET_SECONDARY,
			inZoneWidget: true,
			chatWidgetViewOptions: {
				menus: {
					telemetrySource: 'interactiveEditorWidget-toolbar',
					inputSideToolbar: MENU_INLINE_CHAT_SIDE
				},
				clear: clearDelegate,
				...options,
				rendererOptions: {
					renderTextEditsAsSummary: (uri) => {
						// render when dealing with the current file in the editor
						return isEqual(uri, editors.editor.getModel()?.uri);
					},
					renderDetectedCommandsWithRequest: true,
					...options?.rendererOptions
				},
				defaultMode: ChatMode.Ask
			}
		});
		this._disposables.add(this.widget);

		let revealFn: (() => void) | undefined;
		this._disposables.add(this.widget.chatWidget.onWillMaybeChangeHeight(() => {
			if (this.position) {
				revealFn = this.#createZoneAndScrollRestoreFn(this.position);
			}
		}));
		this._disposables.add(this.widget.onDidChangeHeight(() => {
			if (this.position && !this._usesResizeHeight) {
				// only relayout when visible
				revealFn ??= this.#createZoneAndScrollRestoreFn(this.position);
				const height = this.#computeHeight();
				consoleObservableLogger.debug(`constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService}): height → ${height}`);
				this._relayout(height.linesValue);
				revealFn?.();
				revealFn = undefined;
			}
		}));

		this.create();

		this._disposables.add(autorun(r => {
			const isBusy = this.widget.requestInProgress.read(r);
			consoleObservableLogger.debug(`constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService}): isBusy → ${isBusy}`);
			this.domNode.firstElementChild?.classList.toggle('busy', isBusy);
		}));

		this._disposables.add(addDisposableListener(this.domNode, 'click', e => {
			if (!this.editor.hasWidgetFocus() && !this.widget.hasFocus()) {
				this.editor.focus();
			}
		}, true));


		// todo@jrieken listen ONLY when showing
		const updateCursorIsAboveContextKey = () => {
			consoleObservableLogger.debug('>>> Entering updateCursorIsAboveContextKey()');
			if (!this.position || !this.editor.hasModel()) {
				this.#ctxCursorPosition.reset();
			} else if (this.position.lineNumber === this.editor.getPosition().lineNumber) {
				this.#ctxCursorPosition.set('above');
			} else if (this.position.lineNumber + 1 === this.editor.getPosition().lineNumber) {
				this.#ctxCursorPosition.set('below');
			} else {
				this.#ctxCursorPosition.reset();
				consoleObservableLogger.debug('<<< Exiting updateCursorIsAboveContextKey()');
			}
		};
		this._disposables.add(this.editor.onDidChangeCursorPosition(e => updateCursorIsAboveContextKey()));
		this._disposables.add(this.editor.onDidFocusEditorText(e => updateCursorIsAboveContextKey()));
		updateCursorIsAboveContextKey();
		consoleObservableLogger.debug(`<<< Exiting constructor(location=${location},options=${options},editors=${editors},clearDelegate=${clearDelegate},instaService=${instaService},actionViewItemService=${actionViewItemService},logService=${logService},contextKeyService=${contextKeyService})`);
	}

	protected override _fillContainer(container: HTMLElement): void {
	consoleObservableLogger.debug(`>>> Entering _fillContainer(container=${container})`);

		container.style.setProperty('--vscode-inlineChat-background', 'var(--vscode-editor-background)');

		container.appendChild(this.widget.domNode);
		container.appendChild(this.#terminationCard);
		consoleObservableLogger.debug(`<<< Exiting _fillContainer(container=${container})`);
	}

	showTerminationCard(message: string | IMarkdownString, instaService: IInstantiationService): void {
		this.#terminationStore.clear();

		const markdownMessage = typeof message === 'string'
			? new MarkdownString(message, { supportThemeIcons: true })
			: message;
		const text = renderAsPlaintext(typeof message === 'string' ? new MarkdownString(message) : message);
		consoleObservableLogger.debug(`showTerminationCard(message=${message},instaService=${instaService}): markdownMessage → ${markdownMessage}`);
		consoleObservableLogger.debug(`showTerminationCard(message=${message},instaService=${instaService}): text → ${text}`);

		// Markdown rendering with $(info) icon prefix in scrollable area
		this.#terminationMarkdownMessage.replaceChildren();
		const rendered = this.#terminationStore.add(renderMarkdown(markdownMessage));
		consoleObservableLogger.debug(`showTerminationCard(message=${message},instaService=${instaService}): rendered → ${rendered}`);
		this.#terminationMarkdownMessage.appendChild(rendered.element);
		this.#terminationMarkdownScrollable.getDomNode().classList.remove('hidden');
		this.#terminationMarkdownScrollable.scanDomNode();

		// Toolbar - focus the owning editor before running any action so that
		// EditorAction2-based actions resolve the correct editor instance.
		const editor = this.editor;
		const actionRunner = this.#terminationStore.add(new class extends ActionRunner {
			protected override async runAction(action: IAction, context?: unknown): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering runAction(action=${action},context=${context})`);
				editor.focus();
				return super.runAction(action, context);
			}
		});
		this.#terminationToolbar.replaceChildren();
		this.#terminationStore.add(instaService.createInstance(MenuWorkbenchToolBar, this.#terminationToolbar, MenuId.ChatEditorInlineExecute, {
			telemetrySource: 'inlineChatZone.terminationToolbar',
			hiddenItemStrategy: HiddenItemStrategy.Ignore,
			actionRunner,
			toolbarOptions: {
				primaryGroup: () => true,
				useSeparatorsInPrimaryActions: true
			},
			menuOptions: { renderShortTitle: true },
		}));

		// Flip visibility
		this.widget.domNode.style.display = 'none';
		this.#terminationCard.classList.remove('hidden');

		// Announce for screen readers
		aria.status(text);

		// Relayout
		if (this.position) {
			consoleObservableLogger.debug(`>>> Entering showTerminationCard(message=${message},instaService=${instaService})`);
			const revealFn = this.#createZoneAndScrollRestoreFn(this.position);
			const height = this.#computeHeight();
			consoleObservableLogger.debug(`showTerminationCard(message=${message},instaService=${instaService}): revealFn → ${revealFn}`);
			consoleObservableLogger.debug(`showTerminationCard(message=${message},instaService=${instaService}): height → ${height}`);
			this._relayout(height.linesValue);
			consoleObservableLogger.debug(`<<< Exiting showTerminationCard(message=${message},instaService=${instaService})`);
			revealFn();
		}
	}

	hideTerminationCard(): void {
		this.#terminationStore.clear();
		this.#terminationCard.classList.add('hidden');
		this.widget.domNode.style.display = '';

		// Relayout
		if (this.position) {
			consoleObservableLogger.debug('>>> Entering hideTerminationCard()');
			const revealFn = this.#createZoneAndScrollRestoreFn(this.position);
			const height = this.#computeHeight();
			consoleObservableLogger.debug(`hideTerminationCard(): revealFn → ${revealFn}`);
			consoleObservableLogger.debug(`hideTerminationCard(): height → ${height}`);
			this._relayout(height.linesValue);
			revealFn();
			consoleObservableLogger.debug('<<< Exiting hideTerminationCard()');
		}
	}

	get isShowingTerminationCard(): boolean {
		return !this.#terminationCard.classList.contains('hidden');
	}

	protected override _doLayout(heightInPixel: number): void {

		this.#updatePadding();

		const info = this.editor.getLayoutInfo();
		consoleObservableLogger.debug(`_doLayout(heightInPixel=${heightInPixel}): info → ${info}`);
		const width = info.contentWidth - info.verticalScrollbarWidth;
		// width = Math.min(850, width);

		this.#dimension = new Dimension(width, heightInPixel);
		this.widget.layout(this.#dimension);

		if (this.isShowingTerminationCard) {
			consoleObservableLogger.debug(`>>> Entering _doLayout(heightInPixel=${heightInPixel})`);
			// Set explicit maxHeight on the scrollable and its container so DomScrollableElement
			// knows it needs to show a scrollbar (same pattern as the overlay widget)
			const maxHeight = Math.max(50, heightInPixel - 40); // reserve space for toolbar row
			this.#terminationMarkdownScrollable.getDomNode().style.maxHeight = `${maxHeight}px`;
			this.#terminationMarkdownContainer.style.maxHeight = `${maxHeight}px`;
			this.#terminationMarkdownScrollable.scanDomNode();
			consoleObservableLogger.debug(`_doLayout(heightInPixel=${heightInPixel}): maxHeight → ${maxHeight}`);
		}
	}

	#computeHeight(): { linesValue: number; pixelsValue: number } {
		const editorHeight = this.notebookEditor?.getLayoutInfo().height ?? this.editor.getLayoutInfo().height;
		consoleObservableLogger.debug(`computeHeight(): editorHeight → ${editorHeight}`);

		let innerHeight: number;
		if (this.isShowingTerminationCard) {
			consoleObservableLogger.debug('>>> Entering computeHeight()');
			consoleObservableLogger.debug('<<< Exiting computeHeight()');
			innerHeight = this.#terminationCard.offsetHeight || 80; // fallback before first layout
		} else {
			innerHeight = this.widget.contentHeight;
		}

		const contentHeight = this._decoratingElementsHeight() + Math.min(innerHeight, Math.max(this.widget.minHeight, editorHeight * 0.42));
		const heightInLines = contentHeight / this.editor.getOption(EditorOption.lineHeight);
		consoleObservableLogger.debug(`computeHeight(): contentHeight → ${contentHeight}`);
		return { linesValue: heightInLines, pixelsValue: contentHeight };
	}

	protected override _getResizeBounds(): { minLines: number; maxLines: number } {
		consoleObservableLogger.debug('>>> Entering _getResizeBounds()');
		const lineHeight = this.editor.getOption(EditorOption.lineHeight);
		consoleObservableLogger.debug(`_getResizeBounds(): lineHeight → ${lineHeight}`);
		const decoHeight = this._decoratingElementsHeight();
		consoleObservableLogger.debug(`_getResizeBounds(): decoHeight → ${decoHeight}`);

		const minHeightPx = decoHeight + this.widget.minHeight;
		const maxHeightPx = decoHeight + this.widget.contentHeight;

		consoleObservableLogger.debug('<<< Exiting _getResizeBounds()');
		return {
			minLines: minHeightPx / lineHeight,
			maxLines: maxHeightPx / lineHeight
		};
	}

	protected override _onWidth(_widthInPixel: number): void {
		if (this.#dimension) {
			consoleObservableLogger.debug(`>>> Entering _onWidth(_widthInPixel=${_widthInPixel})`);
			this._doLayout(this.#dimension.height);
			consoleObservableLogger.debug(`<<< Exiting _onWidth(_widthInPixel=${_widthInPixel})`);
		}
	}

	override show(position: Position): void {
		consoleObservableLogger.debug(`>>> Entering show(position=${position})`);
		assertType(this.container);

		this.#updatePadding();

		const revealZone = this.#createZoneAndScrollRestoreFn(position);
		consoleObservableLogger.debug(`show(position=${position}): revealZone → ${revealZone}`);
		super.show(position, this.#computeHeight().linesValue);
		this.widget.chatWidget.setVisible(true);
		this.widget.focus();

		revealZone();
		consoleObservableLogger.debug(`<<< Exiting show(position=${position})`);
	}

	#updatePadding() {
		consoleObservableLogger.debug('>>> Entering updatePadding()');
		assertType(this.container);

		const info = this.editor.getLayoutInfo();
		consoleObservableLogger.debug(`updatePadding(): info → ${info}`);
		const marginWithoutIndentation = info.glyphMarginWidth + info.lineNumbersWidth + info.decorationsWidth;
		this.container.style.paddingLeft = `${marginWithoutIndentation}px`;
		consoleObservableLogger.debug('<<< Exiting updatePadding()');
	}

	reveal(position: Position) {
		consoleObservableLogger.debug(`>>> Entering reveal(position=${position})`);
		const stickyScroll = this.editor.getOption(EditorOption.stickyScroll);
		const magicValue = stickyScroll.enabled ? stickyScroll.maxLineCount : 0;
		consoleObservableLogger.debug(`reveal(position=${position}): stickyScroll → ${stickyScroll}`);
		this.editor.revealLines(position.lineNumber + magicValue, position.lineNumber + magicValue, ScrollType.Immediate);
		this.updatePositionAndHeight(position);
		consoleObservableLogger.debug(`<<< Exiting reveal(position=${position})`);
	}

	override updatePositionAndHeight(position: Position): void {
		consoleObservableLogger.debug(`>>> Entering updatePositionAndHeight(position=${position})`);
		const revealZone = this.#createZoneAndScrollRestoreFn(position);
		consoleObservableLogger.debug(`updatePositionAndHeight(position=${position}): revealZone → ${revealZone}`);
		super.updatePositionAndHeight(position, !this._usesResizeHeight ? this.#computeHeight().linesValue : undefined);
		revealZone();
		consoleObservableLogger.debug(`<<< Exiting updatePositionAndHeight(position=${position})`);
	}

	#createZoneAndScrollRestoreFn(position: Position): () => void {

		const scrollState = StableEditorBottomScrollState.capture(this.editor);
		consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): scrollState → ${scrollState}`);

		const lineNumber = position.lineNumber <= 1 ? 1 : 1 + position.lineNumber;

		return () => {
			scrollState.restore(this.editor);

			const scrollTop = this.editor.getScrollTop();
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): scrollTop → ${scrollTop}`);
			const lineTop = this.editor.getTopForLineNumber(lineNumber);
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): lineTop → ${lineTop}`);
			const zoneTop = lineTop - this.#computeHeight().pixelsValue;
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): zoneTop → ${zoneTop}`);
			const editorHeight = this.editor.getLayoutInfo().height;
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): editorHeight → ${editorHeight}`);
			const lineBottom = this.editor.getBottomForLineNumber(lineNumber);
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): lineBottom → ${lineBottom}`);

			let newScrollTop = zoneTop;
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): newScrollTop → ${newScrollTop}`);
			let forceScrollTop = false;
			consoleObservableLogger.debug(`createZoneAndScrollRestoreFn(position=${position}): forceScrollTop → ${forceScrollTop}`);

			if (lineBottom >= (scrollTop + editorHeight)) {
				// revealing the top of the zone would push out the line we are interested in and
				// therefore we keep the line in the viewport
				newScrollTop = lineBottom - editorHeight;
				forceScrollTop = true;
			}

			if (newScrollTop < scrollTop || forceScrollTop) {
				this.#logService.trace('[IE] REVEAL zone', { zoneTop, lineTop, lineBottom, scrollTop, newScrollTop, forceScrollTop });
				this.editor.setScrollTop(newScrollTop, ScrollType.Immediate);
			}
		};
	}

	protected override revealRange(range: Range, isLastLine: boolean): void {
		consoleObservableLogger.debug(`>>> Entering revealRange(range=${range},isLastLine=${isLastLine})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range},isLastLine=${isLastLine})`);
	}

	override hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		const scrollState = StableEditorBottomScrollState.capture(this.editor);
		consoleObservableLogger.debug(`hide(): scrollState → ${scrollState}`);
		this.#ctxCursorPosition.reset();
		this.#terminationStore.clear();
		this.#terminationCard.classList.add('hidden');
		this.widget.domNode.style.display = '';
		this.widget.chatWidget.setVisible(false);
		super.hide();
		aria.status(localize('inlineChatClosed', 'Closed inline chat widget'));
		scrollState.restore(this.editor);
		consoleObservableLogger.debug('<<< Exiting hide()');
	}
}
