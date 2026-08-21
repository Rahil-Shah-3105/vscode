consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IconLabel, IIconLabelValueOptions } from '../../../../base/browser/ui/iconLabel/iconLabel.js';
import { IListVirtualDelegate } from '../../../../base/browser/ui/list/list.js';
import { IListAccessibilityProvider } from '../../../../base/browser/ui/list/listWidget.js';
import { IDataSource, ITreeNode, ITreeRenderer } from '../../../../base/browser/ui/tree/tree.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { createMatches, FuzzyScore } from '../../../../base/common/filters.js';
import { escapeIcons } from '../../../../base/common/iconLabels.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IEditorOptions } from '../../../../platform/editor/common/editor.js';
import { IWorkbenchDataTreeOptions } from '../../../../platform/list/browser/listService.js';
import { IBreadcrumbsDataSource, IBreadcrumbsOutlineElement, IOutline, IOutlineComparator, IOutlineListConfig, IQuickPickDataSource, IQuickPickOutlineElement, OutlineChangeEvent, OutlineTarget } from '../../../services/outline/browser/outline.js';
import { ChatTreeItem, IChatWidget } from './chat.js';
import { IChatRequestViewModel, isRequestVM } from '../common/model/chatViewModel.js';
import { isChatFollowup } from '../common/chatService/chatService.js';
import { getExplicitFileOrImageAttachmentSummary } from '../common/attachments/chatVariableEntries.js';

/**
 * Derives the display label for a chat request. Reads the prompt text the same
 * way the chat list renders it (followup message, else the parsed request
 * parts) rather than relying on `messageText`, which some providers (e.g.
 * agent-host sessions) leave empty. When there is no prompt text, falls back to
 * an attachment summary (matching the chat list) and finally a numbered label.
 * Collapses whitespace so multi-line prompts render on a single row. Returns raw
 * text; callers that render into an icon-parsing surface (e.g. the quick pick)
 * must escape `$(...)` codicon markup themselves via `escapeIcons`.
 */
export function getChatRequestLabel(request: IChatRequestViewModel, index: number): string {
	const message = request.message;
	let raw: string;
	if (isChatFollowup(message)) {
		consoleObservableLogger.debug(`>>> Entering getChatRequestLabel(request=${request},index=${index})`);
		raw = message.message ?? '';
	} else {
		raw = message.text || (Array.isArray(message.parts) ? message.parts.map(part => part.text).join('') : '');
	}
	const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
	if (text.length > 0) {
	consoleObservableLogger.debug(`getChatRequestLabel(request=${request},index=${index}): text → ${text}`);
		return text;
	}
	return getExplicitFileOrImageAttachmentSummary(request.variables) ?? localize('chatOutline.emptyRequest', "Request {0}", index + 1);
}

/**
 * A single navigable element in a chat outline. Each entry maps to a user
 * request (prompt) in the chat, acting as the top-level "symbol" the user can
 * jump to via Go to Symbol, the Outline pane, and Breadcrumbs.
 */
export class ChatOutlineEntry {

	constructor(
		readonly index: number,
		readonly element: IChatRequestViewModel,
	) { }

	get id(): string {
		return this.element.id;
	}

	get icon(): ThemeIcon {
		return Codicon.commentDiscussion;
	}

	get label(): string {
		return getChatRequestLabel(this.element, this.index);
	}
}

class ChatOutlineVirtualDelegate implements IListVirtualDelegate<ChatOutlineEntry> {
	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return 22;
	}
	getTemplateId(): string {
		consoleObservableLogger.debug('>>> Entering getTemplateId()');
		consoleObservableLogger.debug('<<< Exiting getTemplateId()');
		return ChatOutlineRenderer.templateId;
	}
}

interface IChatOutlineTemplate {
	readonly container: HTMLElement;
	readonly iconClass: HTMLElement;
	readonly iconLabel: IconLabel;
}

class ChatOutlineRenderer implements ITreeRenderer<ChatOutlineEntry, FuzzyScore, IChatOutlineTemplate> {

	static readonly templateId = 'ChatOutlineRenderer';
	readonly templateId = ChatOutlineRenderer.templateId;

	renderTemplate(container: HTMLElement): IChatOutlineTemplate {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		container.classList.add('chat-outline-element');
		const iconClass = document.createElement('div');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): iconClass → ${iconClass}`);
		container.append(iconClass);
		const iconLabel = new IconLabel(container, { supportHighlights: true });
		consoleObservableLogger.debug(`renderTemplate(container=${container}): iconLabel → ${iconLabel}`);
		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { container, iconClass, iconLabel };
	}

	renderElement(node: ITreeNode<ChatOutlineEntry, FuzzyScore>, _index: number, template: IChatOutlineTemplate): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},_index=${_index},template=${template})`);
		const options: IIconLabelValueOptions = {
			matches: createMatches(node.filterData),
			labelEscapeNewLines: true,
		};
		template.iconClass.className = 'element-icon ' + ThemeIcon.asClassNameArray(node.element.icon).join(' ');
		template.iconLabel.setLabel(node.element.label, undefined, options);
		consoleObservableLogger.debug(`<<< Exiting renderElement(node=${node},_index=${_index},template=${template})`);
	}

	disposeTemplate(template: IChatOutlineTemplate): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(template=${template})`);
		template.iconLabel.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(template=${template})`);
	}
}

class ChatOutlineAccessibility implements IListAccessibilityProvider<ChatOutlineEntry> {
	getAriaLabel(element: ChatOutlineEntry): string {
		consoleObservableLogger.debug(`>>> Entering getAriaLabel(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getAriaLabel(element=${element})`);
		return element.label;
	}
	getWidgetAriaLabel(): string {
		consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
		consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
		return localize('chatOutline', "Chat Outline");
	}
}

class ChatOutlineComparator implements IOutlineComparator<ChatOutlineEntry> {
	compareByPosition(a: ChatOutlineEntry, b: ChatOutlineEntry): number {
		consoleObservableLogger.debug(`>>> Entering compareByPosition(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting compareByPosition(a=${a},b=${b})`);
		return a.index - b.index;
	}
	compareByType(a: ChatOutlineEntry, b: ChatOutlineEntry): number {
		consoleObservableLogger.debug(`>>> Entering compareByType(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting compareByType(a=${a},b=${b})`);
		return a.index - b.index;
	}
	compareByName(a: ChatOutlineEntry, b: ChatOutlineEntry): number {
		consoleObservableLogger.debug(`>>> Entering compareByName(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting compareByName(a=${a},b=${b})`);
		return a.label.localeCompare(b.label);
	}
}

class ChatOutlineTreeDataSource implements IDataSource<ChatOutline, ChatOutlineEntry> {
	getChildren(element: ChatOutline | ChatOutlineEntry): Iterable<ChatOutlineEntry> {
		if (element instanceof ChatOutline) {
			consoleObservableLogger.debug(`>>> Entering getChildren(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getChildren(element=${element})`);
			return element.entries;
		}
		return [];
	}
}

class ChatOutlineQuickPickDataSource implements IQuickPickDataSource<ChatOutlineEntry> {
	constructor(private readonly _outline: ChatOutline) { }
	getQuickPickElements(): IQuickPickOutlineElement<ChatOutlineEntry>[] {
		consoleObservableLogger.debug('>>> Entering getQuickPickElements()');
		consoleObservableLogger.debug('<<< Exiting getQuickPickElements()');
		return this._outline.entries.map(entry => ({
			element: entry,
			// Codicons cannot be passed via `iconClasses` in this quick pick (only
			// file icons can); embed the icon inline in the label instead and
			// escape only the request text so `$(...)` in it stays literal.
			label: `$(${entry.icon.id}) ${escapeIcons(entry.label)}`,
			ariaLabel: entry.label,
		}));
	}
}

class ChatOutlineBreadcrumbsDataSource implements IBreadcrumbsDataSource<ChatOutlineEntry> {
	constructor(private readonly _outline: ChatOutline) { }
	getBreadcrumbElements(): readonly IBreadcrumbsOutlineElement<ChatOutlineEntry>[] {
		consoleObservableLogger.debug('>>> Entering getBreadcrumbElements()');
		const active = this._outline.activeElement;
		consoleObservableLogger.debug('<<< Exiting getBreadcrumbElements()');
		return active ? [{ element: active, label: active.label }] : [];
	}
}

export class ChatOutline implements IOutline<ChatOutlineEntry> {

	readonly outlineKind = 'chat';

	private readonly _disposables = new DisposableStore();
	private readonly _onDidChange = this._disposables.add(new Emitter<OutlineChangeEvent>());
	readonly onDidChange: Event<OutlineChangeEvent> = this._onDidChange.event;

	private _entries: ChatOutlineEntry[] = [];
	readonly config: IOutlineListConfig<ChatOutlineEntry>;

	constructor(
		private readonly _widget: IChatWidget,
		target: OutlineTarget,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_widget=${_widget},target=${target})`);
		this._recomputeEntries();

		this._disposables.add(this._widget.onDidChangeViewModel(() => {
			const changed = this._recomputeEntries();
			consoleObservableLogger.debug(`constructor(_widget=${_widget},target=${target}): changed → ${changed}`);
			this._registerViewModelListener();
			if (changed) {
				this._onDidChange.fire({});
			}
		}));
		this._registerViewModelListener();

		const options: IWorkbenchDataTreeOptions<ChatOutlineEntry, FuzzyScore> = {
			collapseByDefault: target === OutlineTarget.Breadcrumbs,
			expandOnlyOnTwistieClick: true,
			multipleSelectionSupport: false,
			accessibilityProvider: new ChatOutlineAccessibility(),
			identityProvider: { getId: element => element.id },
			keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: element => element.label },
		};

		this.config = {
			treeDataSource: new ChatOutlineTreeDataSource(),
			quickPickDataSource: new ChatOutlineQuickPickDataSource(this),
			breadcrumbsDataSource: new ChatOutlineBreadcrumbsDataSource(this),
			delegate: new ChatOutlineVirtualDelegate(),
			renderers: [new ChatOutlineRenderer()],
			comparator: new ChatOutlineComparator(),
			options,
		};
	}

	private readonly _viewModelDisposables = this._disposables.add(new DisposableStore());
	private _registerViewModelListener(): void {
		this._viewModelDisposables.clear();
		const viewModel = this._widget.viewModel;
		if (viewModel) {
			consoleObservableLogger.debug('>>> Entering _registerViewModelListener()');
			this._viewModelDisposables.add(viewModel.onDidChange(() => {
				// The view model fires on every response update (including each
				// streamed chunk). Request symbols don't change during streaming,
				// so only refresh the outline when the entries actually change.
				if (this._recomputeEntries()) {
					this._onDidChange.fire({});
					consoleObservableLogger.debug('<<< Exiting _registerViewModelListener()');
				}
			}));
		}
	}

	private _entriesSignature = '';
	private _recomputeEntries(): boolean {
		const items = this._widget.viewModel?.getItems() ?? [];
		consoleObservableLogger.debug(`_recomputeEntries(): items → ${items}`);
		const entries: ChatOutlineEntry[] = [];
		let index = 0;
		for (const item of items) {
			consoleObservableLogger.debug('>>> Entering _recomputeEntries()');
			if (isRequestVM(item)) {
				entries.push(new ChatOutlineEntry(index++, item));
			}
		}

		const signature = entries.map(entry => `${entry.id}\u0000${entry.label}`).join('\u0001');
		if (signature === this._entriesSignature) {
			return false;
		}

		this._entries = entries;
		this._entriesSignature = signature;
		consoleObservableLogger.debug(`_recomputeEntries(): this._entries → ${this._entries}`);
		return true;
	}

	get entries(): ChatOutlineEntry[] {
		return this._entries;
	}

	get uri(): URI | undefined {
		return this._widget.viewModel?.sessionResource;
	}

	get isEmpty(): boolean {
		return this._entries.length === 0;
	}

	get activeElement(): ChatOutlineEntry | undefined {
		const focus = this._widget.getFocus();
		if (!focus) {
			return undefined;
		}
		return this._entries.find(entry => entry.element === focus);
	}

	reveal(entry: ChatOutlineEntry, _options: IEditorOptions, _sideBySide: boolean, _select: boolean): void {
		consoleObservableLogger.debug(`>>> Entering reveal(entry=${entry},_options=${_options},_sideBySide=${_sideBySide},_select=${_select})`);
		const item: ChatTreeItem = entry.element;
		this._widget.reveal(item);
		this._widget.focus(item);
		consoleObservableLogger.debug(`<<< Exiting reveal(entry=${entry},_options=${_options},_sideBySide=${_sideBySide},_select=${_select})`);
	}

	preview(entry: ChatOutlineEntry): IDisposable {
		consoleObservableLogger.debug(`>>> Entering preview(entry=${entry})`);
		this._widget.reveal(entry.element);
		consoleObservableLogger.debug(`<<< Exiting preview(entry=${entry})`);
		return Disposable.None;
	}

	captureViewState(): IDisposable {
		consoleObservableLogger.debug('>>> Entering captureViewState()');
		consoleObservableLogger.debug('<<< Exiting captureViewState()');
		return Disposable.None;
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

