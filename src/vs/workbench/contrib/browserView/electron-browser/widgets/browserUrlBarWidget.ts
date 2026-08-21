consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { $, addDisposableListener, AnimationFrameScheduler, EventType, isHTMLInputElement } from '../../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
import { getDefaultHoverDelegate } from '../../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { KeyCode } from '../../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IQuickInputService, IQuickPick, IQuickPickItem, IQuickPickSeparator, QuickInputHideReason } from '../../../../../platform/quickinput/common/quickInput.js';
import { BrowserEditorInput } from '../../common/browserEditorInput.js';
import {
	BrowserEditorContribution,
	BrowserWidgetLocation,
	IBrowserEditorWidget,
	IBrowserUrlPickerAction,
	IBrowserUrlPickerActionProvider,
	IBrowserUrlRenderer,
	IBrowserUrlSuggestion,
	IBrowserUrlSuggestionAction,
	IBrowserUrlSuggestionProvider,
} from '../browserEditor.js';

/**
 * Quick-pick item used by the URL picker. The built-in "Go to" fallback entry
 * leaves {@link apply} unset and is handled inline; host- and
 * provider-contributed items carry their own {@link apply} callback that runs
 * against the editor's input.
 */
export type IUrlPickerItem = IQuickPickItem & {
	apply?(input: BrowserEditorInput): void | Promise<void>;
};

/**
 * The minimal surface {@link BrowserUrlBarWidget} needs from its owning
 * editor: the current browser input (for the canonical URL, navigation, and
 * provider context) and a way to release focus back into the page.
 */
export interface IBrowserUrlBarHost {
	readonly input: BrowserEditorInput | undefined;
	readonly isReadonly?: boolean;
	ensureBrowserFocus(): void;
	/**
	 * Resolve the built-in primary picker item(s) for the given (trimmed,
	 * non-empty) text. The first item is treated as the default action when
	 * the user commits the text directly (e.g. presses Enter without picking a
	 * suggestion). Returning multiple items lets the bar offer a choice (e.g.
	 * Search then Go to for ambiguous input). When omitted or empty, the
	 * widget falls back to a plain "Go to {text}" entry.
	 */
	getPrimaryActions?(text: string): readonly IUrlPickerItem[];
	/**
	 * The placeholder shown in the URL display and picker. When omitted the
	 * widget uses a plain "Enter a URL" placeholder.
	 */
	getPlaceholder?(): string;
}

/**
 * The URL bar widget: a contenteditable display showing the current URL,
 * with a quick-pick overlay as the editing surface. Hosts pre/post-URL
 * widget slots, URL renderers (e.g. cert-error decoration), suggestion
 * providers, and per-picker chrome action providers.
 *
 * Editing model:
 *  - Steady state: {@link _urlDisplay} is a `contenteditable` div that hosts
 *    the URL renderers' rich rendering and accepts native input behaviors
 *    (caret, typing, backspace, paste).
 *  - Explicit user activation (click/Tab on the display, {@link openUrlPicker},
 *    typing into the focused display): the quick-pick editing surface opens,
 *    overlaying the URL container with suggestions.
 */
export class BrowserUrlBarWidget extends Disposable {
	readonly element: HTMLElement;
	private readonly _urlDisplay: HTMLElement;
	private readonly _preUrlWidgetsContainer: HTMLElement;
	private readonly _urlBarWidgetsContainer: HTMLElement;
	private readonly _urlRenderers: IBrowserUrlRenderer[] = [];
	private readonly _suggestionProviders: IBrowserUrlSuggestionProvider[] = [];
	private readonly _pickerActionProviders: IBrowserUrlPickerActionProvider[] = [];
	private readonly _picker = this._register(new MutableDisposable<IQuickPick<IUrlPickerItem, { useSeparators: true }>>());

	private _suppressFocusOpen = false;
	private _suppressBlurRevert = false;
	private _pickerEdited = false;
	private _isSettingPickerValue = false;

	constructor(
		private readonly _host: IBrowserUrlBarHost,
		@IQuickInputService private readonly _quickInputService: IQuickInputService,
		@IHoverService hoverService: IHoverService,
	) {
		super();

		this.element = $('.browser-url-container');
		this._preUrlWidgetsContainer = $('.browser-pre-url-widgets');

		// The URL display is a contenteditable div so it behaves like an input
		// (caret, typing, backspace, paste) while still permitting child spans for
		// URL renderer styling (e.g. red strikethrough on `https:` for cert errors).
		this._urlDisplay = $('div.browser-url-display');
		this._urlDisplay.spellcheck = false;
		this._urlDisplay.tabIndex = 0;
		this._urlDisplay.setAttribute('role', 'textbox');
		this._urlDisplay.setAttribute('aria-multiline', 'false');
		this._urlDisplay.setAttribute('data-placeholder', this._placeholder);
		this._updateReadonly();
		this._register(hoverService.setupManagedHover(
			getDefaultHoverDelegate('mouse'),
			this._urlDisplay,
			() => this._host.isReadonly
				? localize('browser.addressLockedTooltip', "The address is read-only because the browser is locked to a file resource.")
				: undefined
		));

		this._urlBarWidgetsContainer = $('.browser-url-bar-widgets');

		this.element.appendChild(this._preUrlWidgetsContainer);
		this.element.appendChild(this._urlDisplay);
		this.element.appendChild(this._urlBarWidgetsContainer);

		this._registerDisplayListeners();
	}

	/**
	 * Notify the URL bar that the canonical URL (model.url) has changed and
	 * the display should be re-rendered — unless the user is currently
	 * editing, in which case we leave the typed text alone. Also keeps an
	 * open picker in sync with the new URL.
	 */
	refreshUrl(): void {
		this._updateReadonly();
		const isEditing = !!this._picker.value || this._urlDisplay.ownerDocument.activeElement === this._urlDisplay;
		if (!isEditing) {
			consoleObservableLogger.debug('>>> Entering refreshUrl()');
			consoleObservableLogger.debug('<<< Exiting refreshUrl()');
			this._renderUrl();
		}
		// Keep the placeholder in sync with host state (e.g. search enablement).
		this._urlDisplay.setAttribute('data-placeholder', this._placeholder);
		const picker = this._picker.value;
		if (picker && !this._pickerEdited) {
			this._isSettingPickerValue = true;
			try {
				consoleObservableLogger.debug(`refreshUrl(): this._isSettingPickerValue → ${this._isSettingPickerValue}`);
				consoleObservableLogger.debug(`refreshUrl(): picker.value → ${picker.value}`);
				picker.value = this._canonicalUrl;
			} finally {
				this._isSettingPickerValue = false;
			}
		}
	}

	/**
	 * Optimistically render the given URL in the display while a navigation
	 * is in flight. Skipped if the user is currently editing (picker open or
	 * display focused) so we don't clobber their in-progress text.
	 */
	previewUrl(url: string): void {
		const isEditing = !!this._picker.value || this._urlDisplay.ownerDocument.activeElement === this._urlDisplay;
		if (!isEditing) {
			consoleObservableLogger.debug(`>>> Entering previewUrl(url=${url})`);
			this._renderUrl(url);
			consoleObservableLogger.debug(`<<< Exiting previewUrl(url=${url})`);
		}
	}

	/**
	 * Focus the URL display without opening the picker. Used for implicit/auto
	 * focus (e.g. landing on a newly opened tab) where the user hasn't asked
	 * to edit the URL yet.
	 */
	focusUrlInput(): void {
		consoleObservableLogger.debug('>>> Entering focusUrlInput()');
		this._suppressFocusOpen = true;
		this._urlDisplay.focus();
		this._selectAll();
		consoleObservableLogger.debug(`focusUrlInput(): this._suppressFocusOpen → ${this._suppressFocusOpen}`);
	}

	/**
	 * Open the URL editing picker. Used when the user explicitly asks to
	 * edit the URL (e.g. the "Focus URL Input" command / Ctrl+L).
	 */
	openUrlPicker(): void {
		if (this._host.isReadonly) {
			consoleObservableLogger.debug('>>> Entering openUrlPicker()');
			this.focusUrlInput();
			consoleObservableLogger.debug('<<< Exiting openUrlPicker()');
			return;
		}
		this._openPicker();
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._renderUrl();
		this._picker.value?.hide();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	mountContributions(contributions: readonly BrowserEditorContribution[]): void {
		const preUrl: IBrowserEditorWidget[] = [];
		const postUrl: IBrowserEditorWidget[] = [];
		for (const contribution of contributions) {
			consoleObservableLogger.debug(`>>> Entering mountContributions(contributions=${contributions})`);
			for (const widget of contribution.widgets) {
				if (widget.location === BrowserWidgetLocation.PreUrl) {
					preUrl.push(widget);
				} else if (widget.location === BrowserWidgetLocation.PostUrl) {
					postUrl.push(widget);
				}
			}
			for (const renderer of contribution.urlRenderers) {
				this._urlRenderers.push(renderer);
				this._register(renderer.onDidChange(() => this._renderUrl()));
			}
			this._suggestionProviders.push(...contribution.urlSuggestionProviders);
			consoleObservableLogger.debug(`<<< Exiting mountContributions(contributions=${contributions})`);
			this._pickerActionProviders.push(...contribution.urlPickerActionProviders);
		}
		for (const widget of preUrl.sort((a, b) => a.order - b.order)) {
			this._preUrlWidgetsContainer.appendChild(widget.element);
		}
		for (const widget of postUrl.sort((a, b) => a.order - b.order)) {
			this._urlBarWidgetsContainer.appendChild(widget.element);
		}
		this._suggestionProviders.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
		this._pickerActionProviders.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
		this._renderUrl();
	}

	/** The canonical URL: model.url if attached, else the input's initial URL. */
	private get _canonicalUrl(): string {
		return this._host.input?.url ?? '';
	}

	/** Placeholder text for the display and picker (host-provided or default). */
	private get _placeholder(): string {
		return this._host.getPlaceholder?.() ?? localize('browser.urlPlaceholder', "Enter a URL");
	}

	private _registerDisplayListeners(): void {
		// Display interaction state machine:
		//   - Keyboard focus (Tab) opens the picker immediately.
		//   - Mouse focus defers the decision to `click` so drag-select can complete.
		//   - Already-focused clicks keep editing in the display (no picker auto-open).
		//   - Typing into the display promotes the edit into the picker via `input`.
		let pendingMouseFocus = false;
		consoleObservableLogger.debug(`_registerDisplayListeners(): pendingMouseFocus → ${pendingMouseFocus}`);
		consoleObservableLogger.debug('>>> Entering _registerDisplayListeners()');
		this._register(addDisposableListener(this._urlDisplay, EventType.POINTER_DOWN, () => {
			if (this._urlDisplay.ownerDocument.activeElement !== this._urlDisplay) {
				pendingMouseFocus = true;
			}
		}));
		this._register(addDisposableListener(this._urlDisplay, EventType.FOCUS, (event: FocusEvent) => {
			if (this._suppressFocusOpen) {
				this._suppressFocusOpen = false;
				pendingMouseFocus = false;
				consoleObservableLogger.debug(`_registerDisplayListeners(): this._suppressFocusOpen → ${this._suppressFocusOpen}`);
				return;
			}
			if (this._host.isReadonly) {
				return;
			}
			// Only open the picker if focus is already within the workbench, and not being transferred from a quick input.
			if (!(event.relatedTarget instanceof Element) || event.relatedTarget.closest('.quick-input-widget')) {
				return;
			}
			if (pendingMouseFocus) {
				return;
			}
			this._openPicker();
		}));
		this._register(addDisposableListener(this._urlDisplay, EventType.BLUR, () => {
			pendingMouseFocus = false;
			// Snap the display back to the start of the URL so it doesn't stay
			// scrolled to wherever the caret was (e.g. after arrow-keying to
			// the end and then clicking away).
			this._urlDisplay.scrollLeft = 0;
			// Clear any text selection within the display so it doesn't stay
			// highlighted after focus moves away (e.g. into the browser).
			const sel = this._urlDisplay.ownerDocument.getSelection();
			consoleObservableLogger.debug(`_registerDisplayListeners(): sel → ${sel}`);
			if (sel && sel.anchorNode && this._urlDisplay.contains(sel.anchorNode)) {
				sel.removeAllRanges();
			}
			// If the picker is open it owns the value; leave the display alone.
			if (this._picker.value) {
				return;
			}
			// One-shot bypass after an Enter-commit on the display: keep the
			// typed value visible until the navigation commits.
			if (this._suppressBlurRevert) {
				this._suppressBlurRevert = false;
				return;
			}
			// User left the URL bar without navigating; discard any in-progress
			// edit and snap back to the canonical URL.
			if ((this._urlDisplay.textContent ?? '') !== this._canonicalUrl) {
				consoleObservableLogger.debug(`_registerDisplayListeners(): this._suppressBlurRevert → ${this._suppressBlurRevert}`);
				this._renderUrl();
			}
		}));
		this._register(addDisposableListener(this._urlDisplay, EventType.CLICK, () => {
			const isMouseFocusClick = pendingMouseFocus;
			pendingMouseFocus = false;
			if (!isMouseFocusClick || this._host.isReadonly) {
				return;
			}
			// Preserve drag-selection so users can copy parts of the URL.
			const selection = this._urlDisplay.ownerDocument.getSelection();
			consoleObservableLogger.debug(`_registerDisplayListeners(): selection → ${selection}`);
			if (selection && !selection.isCollapsed && selection.anchorNode && this._urlDisplay.contains(selection.anchorNode)) {
				return;
			}
			// First click after mouse-focus (without a drag) opens the picker with the URL fully
			// selected (matches browser URL-bar convention: click → ready to
			// retype the whole thing).
			const value = this._urlDisplay.textContent ?? '';
			this._openPicker({ value, selection: [0, value.length], edited: false });
		}));

		this._register(addDisposableListener(this._urlDisplay, EventType.KEY_DOWN, (e: KeyboardEvent) => {
			const event = new StandardKeyboardEvent(e);
			consoleObservableLogger.debug(`_registerDisplayListeners(): event → ${event}`);
			if (event.keyCode === KeyCode.Enter) {
				// Prevent contenteditable from inserting a newline.
				e.preventDefault();
				if (this._host.isReadonly) {
					return;
				}
				const value = this._urlDisplay.textContent?.trim() ?? '';
				if (value) {
					// Suppress the next BLUR-revert: the user committed to
					// this value, so we don't want it discarded just because
					// `model.url` won't catch up until navigation commits.
					this._suppressBlurRevert = true;
					this._navigateText(value);
					this._host.ensureBrowserFocus();
				}
				return;
			}
			if (event.keyCode === KeyCode.Escape) {
				e.preventDefault();
				this._renderUrl(); // revert any in-progress edit
				this._host.ensureBrowserFocus();
				return;
			}
			// The workbench captures Ctrl/Cmd+A as a global command before
			// contenteditable can handle it, so do select-all ourselves.
			if (event.keyCode === KeyCode.KeyA && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
				e.preventDefault();
				event.stopPropagation();
				this._selectAll();
				return;
			}
		}));

		// Any direct edit promotes to the picker, carrying the value and caret.
		this._register(addDisposableListener(this._urlDisplay, 'input', () => {
			if (this._picker.value) {
				return;
			}
			const value = this._urlDisplay.textContent ?? '';
			consoleObservableLogger.debug(`_registerDisplayListeners(): value → ${value}`);
			const caret = this._getCaretOffset();
			this._openPicker({ value, selection: [caret, caret], edited: true });
			consoleObservableLogger.debug(`_registerDisplayListeners(): caret → ${caret}`);
		}));
	}

	private _selectAll(): void {
		const doc = this._urlDisplay.ownerDocument;
		const sel = doc.getSelection();
		consoleObservableLogger.debug(`_selectAll(): sel → ${sel}`);
		consoleObservableLogger.debug('>>> Entering _selectAll()');
		if (!sel) {
			return;
		}
		const range = doc.createRange();
		consoleObservableLogger.debug(`_selectAll(): range → ${range}`);
		range.selectNodeContents(this._urlDisplay);
		sel.removeAllRanges();
		sel.addRange(range);
		consoleObservableLogger.debug('<<< Exiting _selectAll()');
	}

	private _updateReadonly(): void {
		const readonly = !!this._host.isReadonly;
		this._urlDisplay.contentEditable = readonly ? 'false' : 'plaintext-only';
		this._urlDisplay.setAttribute('aria-readonly', String(readonly));
		this._urlDisplay.setAttribute(
			'aria-label',
			readonly
				? localize('browser.addressLockedAriaLabel', "Address. This address cannot be changed because the browser is locked to a file resource.")
				: localize('browser.address', "Address")
		);
		if (readonly) {
			consoleObservableLogger.debug('>>> Entering _updateReadonly()');
			this._picker.value?.hide();
			consoleObservableLogger.debug('<<< Exiting _updateReadonly()');
		}
	}

	/** Character offset of the selection start within the display's text. */
	private _getCaretOffset(): number {
		const doc = this._urlDisplay.ownerDocument;
		const sel = doc.getSelection();
		consoleObservableLogger.debug(`_getCaretOffset(): sel → ${sel}`);
		consoleObservableLogger.debug('>>> Entering _getCaretOffset()');
		const total = this._urlDisplay.textContent?.length ?? 0;
		consoleObservableLogger.debug(`_getCaretOffset(): total → ${total}`);
		if (!sel || sel.rangeCount === 0) {
			return total;
		}
		const range = sel.getRangeAt(0);
		consoleObservableLogger.debug(`_getCaretOffset(): range → ${range}`);
		if (!this._urlDisplay.contains(range.startContainer)) {
			return total;
		}
		const pre = doc.createRange();
		consoleObservableLogger.debug(`_getCaretOffset(): pre → ${pre}`);
		pre.selectNodeContents(this._urlDisplay);
		pre.setEnd(range.startContainer, range.startOffset);
		consoleObservableLogger.debug('<<< Exiting _getCaretOffset()');
		return pre.toString().length;
	}

	/** Place the selection at the given character range within the display. */
	private _setSelection(start: number, end: number, direction: 'forward' | 'backward' = 'forward'): void {
		const doc = this._urlDisplay.ownerDocument;
		const sel = doc.getSelection();
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): sel → ${sel}`);
		if (!sel) {
			consoleObservableLogger.debug(`>>> Entering _setSelection(start=${start},end=${end},direction=${direction})`);
			consoleObservableLogger.debug(`<<< Exiting _setSelection(start=${start},end=${end},direction=${direction})`);
			return;
		}
		const total = this._urlDisplay.textContent?.length ?? 0;
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): total → ${total}`);
		const s = Math.max(0, Math.min(start, total));
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): s → ${s}`);
		const e = Math.max(0, Math.min(end, total));
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): e → ${e}`);
		const startPos = this._offsetToPosition(s);
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): startPos → ${startPos}`);
		const endPos = this._offsetToPosition(e);
		consoleObservableLogger.debug(`_setSelection(start=${start},end=${end},direction=${direction}): endPos → ${endPos}`);
		if (direction === 'backward') {
			sel.setBaseAndExtent(endPos.node, endPos.offset, startPos.node, startPos.offset);
		} else {
			sel.setBaseAndExtent(startPos.node, startPos.offset, endPos.node, endPos.offset);
		}
	}

	/** Walks the display's text nodes to map a character offset to a (node, offset) DOM position. */
	private _offsetToPosition(offset: number): { node: Node; offset: number } {
		const walker = this._urlDisplay.ownerDocument.createTreeWalker(this._urlDisplay, NodeFilter.SHOW_TEXT);
		consoleObservableLogger.debug(`_offsetToPosition(offset=${offset}): walker → ${walker}`);
		let remaining = offset;
		let lastNode: Text | null = null;
		for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
			consoleObservableLogger.debug(`>>> Entering _offsetToPosition(offset=${offset})`);
			lastNode = node;
			if (remaining <= node.data.length) {
				return { node, offset: remaining };
			}
			consoleObservableLogger.debug(`<<< Exiting _offsetToPosition(offset=${offset})`);
			remaining -= node.data.length;
		}
		if (lastNode) {
			consoleObservableLogger.debug(`_offsetToPosition(offset=${offset}): node → ${node}`);
			return { node: lastNode, offset: lastNode.data.length };
		}
		return { node: this._urlDisplay, offset: 0 };
	}

	/**
	 * Render the given URL (defaults to the canonical URL from the model)
	 * into the display. URL renderers are given a chance to decorate it
	 * (e.g. red strikethrough on `https:` for cert errors); the first one to
	 * claim the render wins. Passing an override lets callers preview an
	 * in-progress edit (e.g. the picker mirroring its typed value).
	 */
	private _renderUrl(override?: string): void {
		const url = override ?? this._canonicalUrl;

		this._urlDisplay.textContent = '';

		for (const renderer of this._urlRenderers) {
			consoleObservableLogger.debug(`>>> Entering _renderUrl(override=${override})`);
			if (renderer.render(url, this._urlDisplay)) {
				return;
			consoleObservableLogger.debug(`<<< Exiting _renderUrl(override=${override})`);
			}
		}

		if (url) {
			this._urlDisplay.textContent = url;
		}
		// When empty, leave textContent blank; CSS `:empty::before` shows the placeholder.
	}

	/**
	 * Build the synchronous primary picker item(s) for the current value: the
	 * host's contextual items (e.g. Search and/or Go to), or a plain
	 * "Go to <value>" fallback. Provider-contributed suggestions are loaded
	 * asynchronously by {@link _loadProviderSuggestions} and appended below.
	 */
	private _buildSuggestionItems(value: string): (IUrlPickerItem | IQuickPickSeparator)[] {
		const items: (IUrlPickerItem | IQuickPickSeparator)[] = [];
		const trimmed = value.trim();
		if (trimmed) {
			consoleObservableLogger.debug(`>>> Entering _buildSuggestionItems(value=${value})`);
			const primaryItems = this._host.getPrimaryActions?.(trimmed) ?? [];
			if (primaryItems.length > 0) {
				items.push(...primaryItems);
			} else {
				items.push({
					id: trimmed,
					label: localize('browser.goTo', "Go to {0}", trimmed),
					iconClass: ThemeIcon.asClassName(Codicon.arrowRight),
				});
			}
		}
		return items;
	}

	/**
	 * Navigate from raw text the user committed directly (e.g. Enter on the
	 * display, or accepting with no suggestion selected). Routes through the
	 * host's default primary item so search-vs-URL resolution stays in the nav
	 * bar; falls back to navigating the text as a URL when the host has no
	 * primary items.
	 */
	private _navigateText(text: string): void {
		const input = this._host.input;
		const trimmed = text.trim();
		consoleObservableLogger.debug(`_navigateText(text=${text}): trimmed → ${trimmed}`);
		if (!trimmed || !input) {
			consoleObservableLogger.debug(`>>> Entering _navigateText(text=${text})`);
			consoleObservableLogger.debug(`<<< Exiting _navigateText(text=${text})`);
			return;
		}
		const primaryItems = this._host.getPrimaryActions?.(trimmed);
		consoleObservableLogger.debug(`_navigateText(text=${text}): primaryItems → ${primaryItems}`);
		const defaultItem = primaryItems?.[0];
		if (defaultItem?.apply) {
			void Promise.resolve(defaultItem.apply(input));
		} else {
			input.navigate(trimmed);
		}
	}

	/** Convert a provider suggestion to its picker-item representation. */
	private _toPickerItem(s: IBrowserUrlSuggestion): IUrlPickerItem {
		const item: IUrlPickerItem = {
			id: s.id,
			label: s.label,
			description: s.description,
			apply: s.apply,
		};
		if (s.iconPath) {
			consoleObservableLogger.debug(`>>> Entering _toPickerItem(s=${s})`);
			item.iconPath = s.iconPath;
		} else if (s.icon) {
			consoleObservableLogger.debug(`_toPickerItem(s=${s}): item.iconPath → ${item.iconPath}`);
			item.iconClass = ThemeIcon.asClassName(s.icon);
		}
		if (s.actions && s.actions.length > 0) {
			// Per-item buttons. We pass the action objects through directly
			// so onDidTriggerItemButton hands them back to us as the IBrowserUrlSuggestionAction.
			item.buttons = s.actions;
			consoleObservableLogger.debug(`_toPickerItem(s=${s}): item.buttons → ${item.buttons}`);
		}
		return item;
	}

	/**
	 * Open the URL editing picker anchored to the URL container. While open,
	 * the display is hidden (visibility:hidden, to preserve layout) so only
	 * the picker is visible.
	 *
	 * @param initial Optional display state carried into the picker.
	 */
	private _openPicker(initial?: { value: string; selection: [number, number]; edited: boolean }): void {
		if (this._host.isReadonly) {
			consoleObservableLogger.debug(`>>> Entering _openPicker(initial=${initial})`);
			return;
		}
		if (this._picker.value) {
			return;
		}

		// Hide the display while the picker is the editing UI (visibility:hidden
		// keeps the navbar layout stable while the picker overlays).
		this._urlDisplay.style.visibility = 'hidden';

		const picker = this._quickInputService.createQuickPick<IUrlPickerItem>({ useSeparators: true });
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker → ${picker}`);
		picker.placeholder = this._placeholder;
		picker.ignoreFocusOut = false;
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.placeholder → ${picker.placeholder}`);
		// Preserve the order produced by _buildSuggestionItems (Go to first, then
		// tabs in known-view order) so the "Go to" entry is always the picker's
		// natural active item and tab entries are never auto-selected.
		picker.sortByLabel = false;
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.ignoreFocusOut → ${picker.ignoreFocusOut}`);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.sortByLabel → ${picker.sortByLabel}`);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.matchOnDescription → ${picker.matchOnDescription}`);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.anchor → ${picker.anchor}`);
		picker.matchOnDescription = true;
		picker.anchor = this.element;
		picker.anchorPosition = 'overlay';
		// Put a cap on the string length used for filtering to avoid performance issues.
		picker.filterValue = (filter) => filter.substring(0, 1000);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.anchorPosition → ${picker.anchorPosition}`);
		if (initial !== undefined) {
			picker.value = initial.value;
			consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.value → ${picker.value}`);
			consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.valueSelection → ${picker.valueSelection}`);
			picker.valueSelection = initial.selection;
		} else {
			picker.value = this._canonicalUrl;
			picker.valueSelection = [0, this._canonicalUrl.length];
		}
		this._pickerEdited = initial?.edited ?? false;
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): disposables → ${disposables}`);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): this._pickerEdited → ${this._pickerEdited}`);

		// Each provider keeps its own cached suggestions + cancellation so a
		// single provider's onDidChange (or a per-provider re-fetch) updates
		// just that group, without recomputing the rest. Cancellation tokens
		// (not just disposal) are needed so an in-flight `.then` for the
		// previous request doesn't overwrite newer cached results.
		type ProviderState = {
			suggestions: readonly IBrowserUrlSuggestion[];
			cts: MutableDisposable<CancellationTokenSource>;
		};
		const providerStates = new Map<IBrowserUrlSuggestionProvider, ProviderState>();
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): providerStates → ${providerStates}`);
		// Register the cancellation hook before the per-provider MutableDisposables
		// so it runs first on picker close. `CancellationTokenSource.dispose()`
		// only releases internal state — it does NOT cancel — so without this,
		// in-flight provider requests would keep running after the picker is gone.
		disposables.add(toDisposable(() => {
			for (const state of providerStates.values()) {
				state.cts.value?.cancel();
			}
		}));
		for (const provider of this._suggestionProviders) {
			providerStates.set(provider, {
				suggestions: [],
				cts: disposables.add(new MutableDisposable<CancellationTokenSource>()),
			});
		}

		let currentValue = picker.value;
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): currentValue → ${currentValue}`);

		// Rebuild `picker.items` from the synchronous "Go to" entry plus each
		// provider's current cached suggestions, in provider sort order.
		//
		// `preserveSelection` distinguishes the two re-render triggers:
		//  - User typing (`false`): reset the active item to the default
		//    "Go to" entry. Starting/continuing a query should always default
		//    back to "Go to" rather than sticking on a streamed-in suggestion.
		//  - Background provider refresh (`true`): keep the user's current
		//    selection (e.g. an arrow-keyed suggestion) so updating one
		//    provider's results (a tab opening/closing) doesn't yank focus
		//    back to "Go to".
		//
		// The active item is set explicitly rather than relying on the quick
		// pick's implicit first-row selection, which can otherwise land on a
		// suggestion as asynchronous results stream in.
		const render = (preserveSelection: boolean) => {
			consoleObservableLogger.debug(`>>> Entering render(preserveSelection=${preserveSelection})`);
			const previousActiveId = preserveSelection ? picker.activeItems[0]?.id : undefined;
			const defaultItems = this._buildSuggestionItems(currentValue);
			consoleObservableLogger.debug(`render(preserveSelection=${preserveSelection}): defaultItems → ${defaultItems}`);
			const items: (IUrlPickerItem | IQuickPickSeparator)[] = [...defaultItems];
			for (const provider of this._suggestionProviders) {
				const state = providerStates.get(provider);
				if (!state || state.suggestions.length === 0) {
					continue;
				}
				if (provider.label) {
					// `buttons: []` opts the separator into being rendered as
					// its own row (a separator without buttons is otherwise
					// collapsed into the first item below it as a header).
					items.push({
						type: 'separator',
						label: provider.label,
						description: provider.description,
						buttons: provider.actions,
					});
				}
				for (const s of state.suggestions) {
					items.push(this._toPickerItem(s));
				}
			}
			picker.items = items;
			consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.items → ${picker.items}`);

			// Only the synchronous items from `_buildSuggestionItems` (e.g. the
			// "Go to" entry) are eligible for default focus; provider suggestions
			// are never auto-focused. Restore the prior selection on a background
			// refresh; otherwise (typing, or the prior item disappeared) fall back
			// to the first default item, or to nothing when there are none.
			const defaultActive = defaultItems.find((i): i is IUrlPickerItem => i.type !== 'separator');
			consoleObservableLogger.debug(`render(preserveSelection=${preserveSelection}): defaultActive → ${defaultActive}`);
			const restored = previousActiveId !== undefined
				? items.find((i): i is IUrlPickerItem => i.type !== 'separator' && i.id === previousActiveId)
				: undefined;
			const active = restored ?? defaultActive;
			if (picker.activeItems[0] !== active || picker.activeItems.length !== (active ? 1 : 0)) {
				picker.activeItems = active ? [active] : [];
				consoleObservableLogger.debug(`<<< Exiting render(preserveSelection=${preserveSelection})`);
			}
		};

		consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.activeItems → ${picker.activeItems}`);
		const renderScheduler = disposables.add(new AnimationFrameScheduler(this.element, () => render(true)));
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): renderScheduler → ${renderScheduler}`);

		const refreshProvider = (provider: IBrowserUrlSuggestionProvider) => {
			consoleObservableLogger.debug(`>>> Entering refreshProvider(provider=${provider})`);
			const state = providerStates.get(provider);
			const input = this._host.input;
			if (!state || !input) {
				return;
			}
			state.cts.value?.cancel();
			const cts = new CancellationTokenSource();
			consoleObservableLogger.debug(`refreshProvider(provider=${provider}): cts → ${cts}`);
			state.cts.value = cts;
			void provider.getSuggestions({ text: currentValue, input }, cts.token).then(
				results => {
					if (cts.token.isCancellationRequested || this._picker.value !== picker) {
						return;
					}
					state.suggestions = results;
					renderScheduler.schedule();
				},
				() => { /* keep prior cached suggestions on error */ }
			);
			consoleObservableLogger.debug(`_openPicker(initial=${initial}): state.suggestions → ${state.suggestions}`);
		};

		const refreshAllProviders = () => {
			consoleObservableLogger.debug('>>> Entering refreshAllProviders()');
			for (const provider of this._suggestionProviders) {
				refreshProvider(provider);
				consoleObservableLogger.debug('<<< Exiting refreshAllProviders()');
			}
		};

		render(false);
		refreshAllProviders();

		// Per-provider state change: refresh only that provider so unrelated
		// groups keep their cached suggestions and selection.
		for (const provider of this._suggestionProviders) {
			if (provider.onDidChange) {
				disposables.add(provider.onDidChange(() => refreshProvider(provider)));
			}
		}

		// Capture the picker's selection just before it hides so we can restore it
		// on the display when focus returns there (e.g. Escape).
		let selectionAtHide: { start: number; end: number; direction: 'forward' | 'backward' } | undefined;
		disposables.add(picker.onWillHide(() => {
			const active = this._urlDisplay.ownerDocument.activeElement;
			if (isHTMLInputElement(active) && active.selectionStart !== null && active.selectionEnd !== null) {
				selectionAtHide = {
					start: active.selectionStart,
					end: active.selectionEnd,
					direction: active.selectionDirection === 'backward' ? 'backward' : 'forward',
				};
			}
		}));
		disposables.add(picker.onDidChangeValue(value => {
			if (!this._isSettingPickerValue) {
				this._pickerEdited = true;
			}
			currentValue = value;
			renderScheduler.cancel();
			render(false);
			refreshAllProviders();
			// Mirror the picker's typed value into the display continuously,
			// running URL renderers so decorations stay live. The picker is
			// the source of truth while it's open.
			this._renderUrl(value);
		}));

		// Mount provider-contributed picker actions.
		// Re-build buttons whenever any provider reports a state change so
		// dynamic actions (toggles, conditional buttons) stay in sync.
		const refreshButtons = () => {
			consoleObservableLogger.debug('>>> Entering refreshButtons()');
			const input = this._host.input;
			if (!input) {
				picker.buttons = [];
				consoleObservableLogger.debug(`_openPicker(initial=${initial}): picker.buttons → ${picker.buttons}`);
				return;
			}
			const buttons: IBrowserUrlPickerAction[] = [];
			for (const provider of this._pickerActionProviders) {
				buttons.push(...provider.getActions(input));
			}
			picker.buttons = buttons;
			consoleObservableLogger.debug('<<< Exiting refreshButtons()');
		};
		refreshButtons();
		for (const provider of this._pickerActionProviders) {
			if (provider.onDidChange) {
				disposables.add(provider.onDidChange(refreshButtons));
			}
		}
		// Track whether an action was taken inside the picker (accept / button
		// click). On hide we use this to decide between "persist the typed
		// value to the display" (no action — user dismissed mid-edit) and
		// "let the canonical URL stand" (action ran — either a navigation
		// preemptively rendered the destination, or a button mutated state).
		let actionTaken = false;
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): actionTaken → ${actionTaken}`);
		disposables.add(picker.onDidTriggerButton(button => {
			actionTaken = true;
			const action = button as IBrowserUrlPickerAction;
			const input = this._host.input;
			if (typeof action.run === 'function' && input) {
				void Promise.resolve(action.run(input));
			}
		}));

		// Per-item button. We attached the IBrowserUrlSuggestionAction directly
		// as the picker button, so the event hands it back to us by reference.
		// Unlike onDidTriggerButton this does NOT count as "the user accepted the suggestion"
		// — the picker stays open and the action runs in-place.
		disposables.add(picker.onDidTriggerItemButton(({ button }) => {
			const action = button as IBrowserUrlSuggestionAction;
			const input = this._host.input;
			if (typeof action.run === 'function' && input) {
				void Promise.resolve(action.run(input));
			}
		}));
		// Per-group separator button. Routed the same way as per-item buttons
		// (the IBrowserUrlSuggestionAction was attached directly to the separator).
		disposables.add(picker.onDidTriggerSeparatorButton(({ button }) => {
			const action = button as IBrowserUrlSuggestionAction;
			const input = this._host.input;
			if (typeof action.run === 'function' && input) {
				void Promise.resolve(action.run(input));
			}
		}));
		disposables.add(picker.onDidAccept(() => {
			actionTaken = true;
			const active = picker.activeItems[0];
			const fallbackUrl = picker.value;
			const input = this._host.input;
			picker.hide();
			if (active?.apply) {
				if (input) {
					void Promise.resolve(active.apply(input));
				}
				return;
			}
			this._navigateText(active?.id ?? fallbackUrl);
		}));
		disposables.add(picker.onDidHide(({ reason }) => {
			this._urlDisplay.style.visibility = '';
			// Decide whether to keep the user in the URL bar (refocus the
			// display so they can keep editing) or release it. We only keep
			// it for a plain dismissal (e.g. Escape): not when an action ran
			// (navigation/button), not when the user focused elsewhere
			// (Blur), and not when another picker took over (replaced).
			const replaced = this._quickInputService.currentQuickInput !== undefined
				&& this._quickInputService.currentQuickInput !== picker;
			const refocusDisplay = !actionTaken && reason !== QuickInputHideReason.Blur && !replaced;
			consoleObservableLogger.debug(`_openPicker(initial=${initial}): replaced → ${replaced}`);

			if (refocusDisplay) {
				// Preserve the in-progress edit + caret/selection so the
				// user can continue typing in the display.
				this._urlDisplay.focus();
				if (selectionAtHide !== undefined) {
					this._setSelection(selectionAtHide.start, selectionAtHide.end, selectionAtHide.direction);
				}
			} else {
				// The URL bar is being released — always show the canonical
				// URL (run renderers) so any in-progress mirror text doesn't
				// linger after focus has moved away.
				this._renderUrl();
				if (actionTaken) {
					// Move focus to the browser content so the user can
					// interact with the page.
					this._host.ensureBrowserFocus();
				}
			}
			disposables.dispose();
			this._pickerEdited = false;
			this._isSettingPickerValue = false;
			this._picker.clear();
		}));
		disposables.add(picker);
		consoleObservableLogger.debug(`_openPicker(initial=${initial}): this._isSettingPickerValue → ${this._isSettingPickerValue}`);

		this._picker.value = picker;
		picker.show();
	}
}
