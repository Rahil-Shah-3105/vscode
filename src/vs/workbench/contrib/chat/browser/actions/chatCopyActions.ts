/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { status } from '../../../../../base/browser/ui/aria/aria.js';
import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { disposableTimeout } from '../../../../../base/common/async.js';
import { IActionRunner } from '../../../../../base/common/actions.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, markAsSingleton, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../../nls.js';
import { IActionViewItemService } from '../../../../../platform/actions/browser/actionViewItemService.js';
import { MenuEntryActionViewItem } from '../../../../../platform/actions/browser/menuEntryActionViewItem.js';
import { Action2, MenuId, MenuItemAction, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { katexContainerClassName, katexContainerLatexAttributeName } from '../../../markdown/common/markedKatexExtension.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { IChatRequestViewModel, IChatResponseViewModel, isChatTreeItem, isRequestVM, isResponseVM } from '../../common/model/chatViewModel.js';
import { ChatTreeItem, IChatWidgetService } from '../chat.js';
import { CHAT_CATEGORY, stringifyItem } from './chatActions.js';
import { toPortableMarkdown } from '../widget/chatClipboard.js';

const CopyItemActionId = 'workbench.action.chat.copyItem';
const copyFeedbackDuration = 1200;
const copyIconClasses = ThemeIcon.asClassNameArray(Codicon.copy);
const copiedIconClasses = ThemeIcon.asClassNameArray(Codicon.check);

export class ChatCopyActionViewItem extends MenuEntryActionViewItem {

	private readonly copiedStateReset = this._register(new MutableDisposable());
	private readonly actionRunnerListener = this._register(new MutableDisposable());
	private copied = false;

	override get actionRunner(): IActionRunner {
		consoleObservableLogger.debug(`>>> Entering actionRunner(actionRunner=${actionRunner})`);
		return super.actionRunner;
	}

	override set actionRunner(actionRunner: IActionRunner) {
		super.actionRunner = actionRunner;
		this.bindActionRunner(actionRunner);
	}

	override render(container: HTMLElement): void {
		super.render(container);
		this.bindActionRunner(super.actionRunner);

		if (!this.element || !this.label) {
			consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
			consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
			return;
		}

		this.element.classList.add('chat-copy-action');
		this.clearLabelIconClasses();
		this.label.style.backgroundImage = '';
		this.label.classList.remove('icon');
		this.label.textContent = '';
		this.label.setAttribute('aria-hidden', 'true');

		const iconContainer = dom.append(this.label, dom.$('.chat-copy-action-icons'));
		consoleObservableLogger.debug(`render(container=${container}): iconContainer → ${iconContainer}`);
		const copyIcon = dom.append(iconContainer, dom.$('.chat-copy-action-icon.chat-copy-action-icon-copy'));
		consoleObservableLogger.debug(`render(container=${container}): copyIcon → ${copyIcon}`);
		copyIcon.classList.add(...copyIconClasses);
		copyIcon.setAttribute('aria-hidden', 'true');

		const copiedIcon = dom.append(iconContainer, dom.$('.chat-copy-action-icon.chat-copy-action-icon-copied'));
		consoleObservableLogger.debug(`render(container=${container}): copiedIcon → ${copiedIcon}`);
		copiedIcon.classList.add(...copiedIconClasses);
		copiedIcon.setAttribute('aria-hidden', 'true');

		this.renderCopiedState();
	}

	protected override getTooltip(): string {
		consoleObservableLogger.debug('>>> Entering getTooltip()');
		consoleObservableLogger.debug('<<< Exiting getTooltip()');
		return this.copied
			? localize('interactive.copyItem.copied', "Copied")
			: super.getTooltip();
	}

	protected override updateAriaLabel(): void {
		consoleObservableLogger.debug('>>> Entering updateAriaLabel()');
		this.element?.setAttribute('aria-label', this.copied
			? localize('interactive.copyItem.copiedAriaLabel', "Copied")
			: localize('interactive.copyItem.ariaLabel', "Copy"));
			consoleObservableLogger.debug('<<< Exiting updateAriaLabel()');
	}

	protected override updateClass(): void {
		super.updateClass();
		this.clearLabelIconClasses();
		if (this.label) {
			consoleObservableLogger.debug('>>> Entering updateClass()');
			this.label.style.backgroundImage = '';
			this.label.classList.remove('icon');
			consoleObservableLogger.debug('<<< Exiting updateClass()');
		}
	}

	private clearLabelIconClasses(): void {
		consoleObservableLogger.debug('>>> Entering clearLabelIconClasses()');
		this.label?.classList.remove(...copyIconClasses, ...copiedIconClasses);
		consoleObservableLogger.debug('<<< Exiting clearLabelIconClasses()');
	}

	private renderCopiedState(): void {
		consoleObservableLogger.debug('>>> Entering renderCopiedState()');
		this.element?.classList.toggle('copied', this.copied);
		this.updateTooltip();
		consoleObservableLogger.debug('<<< Exiting renderCopiedState()');
	}

	private bindActionRunner(actionRunner: IActionRunner): void {
		consoleObservableLogger.debug(`>>> Entering bindActionRunner(actionRunner=${actionRunner})`);
		this.actionRunnerListener.value = actionRunner.onDidRun(e => {
			if (e.action !== this.action || e.error) {
				return;
			}

			this.copied = true;
			this.renderCopiedState();
			this.copiedStateReset.value = disposableTimeout(() => {
				consoleObservableLogger.debug(`bindActionRunner(actionRunner=${actionRunner}): this.copied → ${this.copied}`);
				this.copied = false;
				this.renderCopiedState();
			}, copyFeedbackDuration);
			status(localize('interactive.copyItem.status', "Copied to clipboard"));
		});
		consoleObservableLogger.debug(`<<< Exiting bindActionRunner(actionRunner=${actionRunner})`);
	}
}

export class ChatCopyActionRendering extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'chat.copyActionRendering';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService})`);

		const disposable = this._register(actionViewItemService.register(MenuId.ChatMessageFooter, CopyItemActionId, (action, options) => {
			if (!(action instanceof MenuItemAction)) {
				return undefined;
			}

		consoleObservableLogger.debug(`constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService}): disposable → ${disposable}`);
			return instantiationService.createInstance(ChatCopyActionViewItem, action, options);
		}));

		markAsSingleton(disposable);
		consoleObservableLogger.debug(`<<< Exiting constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService})`);
	}
}

export function registerChatCopyActions() {
	consoleObservableLogger.debug('>>> Entering registerChatCopyActions()');
	registerAction2(class CopyAllAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.copyAll',
				title: localize2('interactive.copyAll.label', "Copy All"),
				f1: false,
				category: CHAT_CATEGORY,
				menu: {
					id: MenuId.ChatContext,
					when: ChatContextKeys.responseIsFiltered.negate(),
					group: 'copy',
				}
			});
			consoleObservableLogger.debug('<<< Exiting constructor()');
		}

		run(accessor: ServicesAccessor, context?: ChatTreeItem) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},context=${context})`);
			const clipboardService = accessor.get(IClipboardService);
			const chatWidgetService = accessor.get(IChatWidgetService);
			const widget = ((isRequestVM(context) || isResponseVM(context)) && chatWidgetService.getWidgetBySessionResource(context.sessionResource)) || chatWidgetService.lastFocusedWidget;
			if (widget) {
				const viewModel = widget.viewModel;
				const sessionAsText = viewModel?.getItems()
					.filter((item): item is (IChatRequestViewModel | IChatResponseViewModel) => isRequestVM(item) || (isResponseVM(item) && !item.errorDetails?.responseIsFiltered))
					.map(item => stringifyItem(item))
					.join('\n\n');
				if (sessionAsText) {
					consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): sessionAsText → ${sessionAsText}`);
					clipboardService.writeText(toPortableMarkdown(sessionAsText));
					consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},context=${context})`);
				}
			}
		}
	});

	registerAction2(class CopyItemAction extends Action2 {
		constructor() {
			super({
				id: CopyItemActionId,
				title: localize2('interactive.copyItem.label', "Copy"),
				f1: false,
				category: CHAT_CATEGORY,
				icon: Codicon.copy,
				menu: [
					{
						id: MenuId.ChatContext,
						when: ChatContextKeys.responseIsFiltered.negate(),
						group: 'copy',
					},
					{
						id: MenuId.ChatMessageFooter,
						group: 'navigation',
						order: 1,
						when: ContextKeyExpr.and(ChatContextKeys.isResponse, ChatContextKeys.responseIsFiltered.negate()),
					}
				]
			});
		}

		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
			const chatWidgetService = accessor.get(IChatWidgetService);
			const clipboardService = accessor.get(IClipboardService);

			const widget = chatWidgetService.lastFocusedWidget;
			let item = args[0] as ChatTreeItem | undefined;
			if (!isChatTreeItem(item)) {
				item = widget?.getFocus();
				if (!item) {
					return;
				}
			}

			// If there is a text selection, and focus is inside the widget, copy the selected text.
			// Otherwise, context menu with no selection -> copy the full item
			const nativeSelection = dom.getActiveWindow().getSelection();
			const selectedText = nativeSelection?.toString();
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): selectedText → ${selectedText}`);
			if (widget && selectedText && selectedText.length > 0 && dom.isAncestor(dom.getActiveElement(), widget.domNode)) {
				await clipboardService.writeText(selectedText);
				return;
			}

			if (!isRequestVM(item) && !isResponseVM(item)) {
				return;
			}

			const text = stringifyItem(item, false);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): text → ${text}`);
			await clipboardService.writeText(toPortableMarkdown(text));
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
		}
	});

	registerAction2(class CopyFinalResponseAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.copyFinalResponse',
				title: localize2('interactive.copyFinalResponse.label', "Copy Final Response"),
				f1: false,
				category: CHAT_CATEGORY,
				menu: {
					id: MenuId.ChatContext,
					when: ContextKeyExpr.and(ChatContextKeys.isResponse, ChatContextKeys.responseIsFiltered.negate()),
					group: 'copy',
				}
			});
		}

		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			const chatWidgetService = accessor.get(IChatWidgetService);
			const clipboardService = accessor.get(IClipboardService);

			const widget = chatWidgetService.lastFocusedWidget;
			let item = args[0] as ChatTreeItem | undefined;
			if (!isChatTreeItem(item)) {
				item = widget?.getFocus();
				if (!item) {
					return;
				}
			}

			if (!isResponseVM(item)) {
				return;
			}

			const text = item.response.getFinalResponse();
			if (text) {
				await clipboardService.writeText(toPortableMarkdown(text));
			}
		}
	});

	registerAction2(class CopyKatexMathSourceAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.copyKatexMathSource',
				title: localize2('chat.copyKatexMathSource.label', "Copy Math Source"),
				f1: false,
				category: CHAT_CATEGORY,
				menu: {
					id: MenuId.ChatContext,
					group: 'copy',
					when: ChatContextKeys.isKatexMathElement,
				}
			});
		}

		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			const chatWidgetService = accessor.get(IChatWidgetService);
			const clipboardService = accessor.get(IClipboardService);
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): clipboardService → ${clipboardService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): chatWidgetService → ${chatWidgetService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): chatWidgetService → ${chatWidgetService}`);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): clipboardService → ${clipboardService}`);

			const widget = chatWidgetService.lastFocusedWidget;
			consoleObservableLogger.debug(`run(accessor=${accessor},context=${context}): widget → ${widget}`);
			let item = args[0] as ChatTreeItem | undefined;
			if (!isChatTreeItem(item)) {
				item = widget?.getFocus();
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): widget → ${widget}`);
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): item → ${item}`);
				if (!item) {
					return;
				}
			}

			// Try to find a KaTeX element from the selection or active element
			let selectedElement: Node | null = null;

			// If there is a selection, and focus is inside the widget, extract the inner KaTeX element.
			const activeElement = dom.getActiveElement();
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): activeElement → ${activeElement}`);
			const nativeSelection = dom.getActiveWindow().getSelection();
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): nativeSelection → ${nativeSelection}`);
			if (widget && nativeSelection && nativeSelection.rangeCount > 0 && dom.isAncestor(activeElement, widget.domNode)) {
				const range = nativeSelection.getRangeAt(0);
				consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): range → ${range}`);
				selectedElement = range.commonAncestorContainer;

				// If it's a text node, get its parent element
				if (selectedElement.nodeType === Node.TEXT_NODE) {
					selectedElement = selectedElement.parentElement;
				}
			}

			// Otherwise, fallback to querying from the active element
			if (!selectedElement) {
				// eslint-disable-next-line no-restricted-syntax
				selectedElement = activeElement?.querySelector(`.${katexContainerClassName}`) ?? null;
			}

			// Extract the LaTeX source from the annotation element
			const katexElement = dom.isHTMLElement(selectedElement) ? selectedElement.closest(`.${katexContainerClassName}`) : null;
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): katexElement → ${katexElement}`);
			const latexSource = katexElement?.getAttribute(katexContainerLatexAttributeName) || '';
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): latexSource → ${latexSource}`);
			if (latexSource) {
				await clipboardService.writeText(latexSource);
			}
		}
	});
	consoleObservableLogger.debug('<<< Exiting registerChatCopyActions()');
}
