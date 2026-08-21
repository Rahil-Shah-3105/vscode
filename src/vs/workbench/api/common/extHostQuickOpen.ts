/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { Emitter } from '../../../base/common/event.js';
import { dispose, IDisposable } from '../../../base/common/lifecycle.js';
import { ExtHostCommands } from './extHostCommands.js';
import { IExtHostWorkspaceProvider } from './extHostWorkspace.js';
import { InputBox, InputBoxOptions, InputBoxValidationMessage, QuickInput, QuickInputButton, QuickPick, QuickPickItem, QuickPickItemButtonEvent, QuickPickOptions, WorkspaceFolder, WorkspaceFolderPickOptions } from 'vscode';
import { ExtHostQuickOpenShape, IMainContext, MainContext, TransferQuickInput, TransferQuickInputButton, TransferQuickPickItemOrSeparator } from './extHost.protocol.js';
import { QuickInputButtons, QuickPickItemKind, InputBoxValidationSeverity } from './extHostTypes.js';
import { isCancellationError } from '../../../base/common/errors.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { coalesce } from '../../../base/common/arrays.js';
import Severity from '../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { checkProposedApiEnabled } from '../../services/extensions/common/extensions.js';
import { IconPath, MarkdownString } from './extHostTypeConverters.js';

export type Item = string | QuickPickItem;

export interface ExtHostQuickOpen {
	showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: QuickPickItem[] | Promise<QuickPickItem[]>, options: QuickPickOptions & { canPickMany: true }, token?: CancellationToken): Promise<QuickPickItem[] | undefined>;
	showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: string[] | Promise<string[]>, options?: QuickPickOptions, token?: CancellationToken): Promise<string | undefined>;
	showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: QuickPickItem[] | Promise<QuickPickItem[]>, options?: QuickPickOptions, token?: CancellationToken): Promise<QuickPickItem | undefined>;
	showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: Item[] | Promise<Item[]>, options?: QuickPickOptions, token?: CancellationToken): Promise<Item | Item[] | undefined>;

	showInput(options?: InputBoxOptions, token?: CancellationToken): Promise<string | undefined>;

	showWorkspaceFolderPick(options?: WorkspaceFolderPickOptions, token?: CancellationToken): Promise<WorkspaceFolder | undefined>;

	createQuickPick<T extends QuickPickItem>(extension: IExtensionDescription): QuickPick<T>;

	createInputBox(extension: IExtensionDescription): InputBox;
}

export function createExtHostQuickOpen(mainContext: IMainContext, workspace: IExtHostWorkspaceProvider, commands: ExtHostCommands): ExtHostQuickOpenShape & ExtHostQuickOpen {
	consoleObservableLogger.debug(`>>> Entering createExtHostQuickOpen(mainContext=${mainContext},workspace=${workspace},commands=${commands})`);
	const proxy = mainContext.getProxy(MainContext.MainThreadQuickOpen);
	consoleObservableLogger.debug(`createExtHostQuickOpen(mainContext=${mainContext},workspace=${workspace},commands=${commands}): proxy → ${proxy}`);

	class ExtHostQuickOpenImpl implements ExtHostQuickOpenShape {

		private _workspace: IExtHostWorkspaceProvider;
		private _commands: ExtHostCommands;

		private _onDidSelectItem?: (handle: number) => void;
		private _validateInput?: (input: string) => string | InputBoxValidationMessage | undefined | null | Thenable<string | InputBoxValidationMessage | undefined | null>;

		private _sessions = new Map<number, ExtHostQuickInput>();

		private _instances = 0;

		constructor(workspace: IExtHostWorkspaceProvider, commands: ExtHostCommands) {
			consoleObservableLogger.debug(`>>> Entering constructor(workspace=${workspace},commands=${commands})`);
			this._workspace = workspace;
			this._commands = commands;
			consoleObservableLogger.debug(`constructor(workspace=${workspace},commands=${commands}): this._workspace → ${this._workspace}`);
		}

		showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: QuickPickItem[] | Promise<QuickPickItem[]>, options: QuickPickOptions & { canPickMany: true }, token?: CancellationToken): Promise<QuickPickItem[] | undefined>;
		showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: string[] | Promise<string[]>, options?: QuickPickOptions, token?: CancellationToken): Promise<string | undefined>;
		showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: QuickPickItem[] | Promise<QuickPickItem[]>, options?: QuickPickOptions, token?: CancellationToken): Promise<QuickPickItem | undefined>;
		showQuickPick(extension: IExtensionDescription, itemsOrItemsPromise: Item[] | Promise<Item[]>, options?: QuickPickOptions, token: CancellationToken = CancellationToken.None): Promise<Item | Item[] | undefined> {
			// clear state from last invocation
			this._onDidSelectItem = undefined;

			const itemsPromise = Promise.resolve(itemsOrItemsPromise);

			const instance = ++this._instances;

			const quickPickWidget = proxy.$show(instance, {
				title: options?.title,
				placeHolder: options?.placeHolder,
				prompt: options?.prompt,
				matchOnDescription: options?.matchOnDescription,
				matchOnDetail: options?.matchOnDetail,
				ignoreFocusLost: options?.ignoreFocusOut,
				canPickMany: options?.canPickMany,
			}, token);

			const widgetClosedMarker = {};
			const widgetClosedPromise = quickPickWidget.then(() => widgetClosedMarker);

			return Promise.race([widgetClosedPromise, itemsPromise]).then(result => {
				if (result === widgetClosedMarker) {
					consoleObservableLogger.debug(`showQuickPick(extension=${extension},itemsOrItemsPromise=${itemsOrItemsPromise},options=${options},token=<redacted>): widgetClosedPromise → ${widgetClosedPromise}`);
					return undefined;
				}

				return itemsPromise.then(items => {

					const pickItems: TransferQuickPickItemOrSeparator[] = [];
					for (let handle = 0; handle < items.length; handle++) {
						const item = items[handle];
						if (typeof item === 'string') {
							pickItems.push({ label: item, handle });
						} else if (item.kind === QuickPickItemKind.Separator) {
							pickItems.push({ type: 'separator', label: item.label });
						} else {
							if (item.tooltip) {
								checkProposedApiEnabled(extension, 'quickPickItemTooltip');
							}

							pickItems.push({
								label: item.label,
								iconPathDto: IconPath.from(item.iconPath),
								description: item.description,
								detail: item.detail,
								picked: item.picked,
								alwaysShow: item.alwaysShow,
								tooltip: MarkdownString.fromStrict(item.tooltip),
								resourceUri: item.resourceUri,
								handle
							});
						}
					}

					// handle selection changes
					if (options && typeof options.onDidSelectItem === 'function') {
						this._onDidSelectItem = (handle) => {
							options.onDidSelectItem!(items[handle]);
						};
					}

					// show items
					proxy.$setItems(instance, pickItems);

					return quickPickWidget.then(handle => {
						if (typeof handle === 'number') {
							return items[handle];
						} else if (Array.isArray(handle)) {
							return handle.map(h => items[h]);
						}
						return undefined;
					});
				});
			}).then(undefined, err => {
				if (isCancellationError(err)) {
					return undefined;
				}

				proxy.$setError(instance, err);

				return Promise.reject(err);
			});
		}

		$onItemSelected(handle: number): void {
			this._onDidSelectItem?.(handle);
			consoleObservableLogger.debug(`<<< Exiting $onItemSelected(handle=${handle})`);
		}

		// ---- input

		showInput(options?: InputBoxOptions, token: CancellationToken = CancellationToken.None): Promise<string | undefined> {

			// global validate fn used in callback below
			this._validateInput = options?.validateInput;

			return proxy.$input(options, typeof this._validateInput === 'function', token)
				.then(undefined, err => {
					if (isCancellationError(err)) {
						return undefined;
					}

					return Promise.reject(err);
				});
		}

		async $validateInput(input: string): Promise<string | { content: string; severity: Severity } | null | undefined> {
			if (!this._validateInput) {
				consoleObservableLogger.debug(`>>> Entering $validateInput(input=${input})`);
				consoleObservableLogger.debug(`<<< Exiting $validateInput(input=${input})`);
				return;
			}

			const result = await this._validateInput(input);
			consoleObservableLogger.debug(`$validateInput(input=${input}): result → ${result}`);
			if (!result || typeof result === 'string') {
				return result;
			}

			let severity: Severity;
			switch (result.severity) {
				case InputBoxValidationSeverity.Info:
					severity = Severity.Info;
					break;
				case InputBoxValidationSeverity.Warning:
					severity = Severity.Warning;
					break;
				case InputBoxValidationSeverity.Error:
					severity = Severity.Error;
					break;
				default:
					severity = result.message ? Severity.Error : Severity.Ignore;
					break;
			}

			return {
				content: result.message,
				severity
			};
		}

		// ---- workspace folder picker

		async showWorkspaceFolderPick(options?: WorkspaceFolderPickOptions, token = CancellationToken.None): Promise<WorkspaceFolder | undefined> {
			const selectedFolder = await this._commands.executeCommand<WorkspaceFolder>('_workbench.pickWorkspaceFolder', [options]);
			if (!selectedFolder) {
				return undefined;
			}
			const workspaceFolders = await this._workspace.getWorkspaceFolders2();
			if (!workspaceFolders) {
				return undefined;
			}
			return workspaceFolders.find(folder => folder.uri.toString() === selectedFolder.uri.toString());
		}

		// ---- QuickInput

		createQuickPick<T extends QuickPickItem>(extension: IExtensionDescription): QuickPick<T> {
			consoleObservableLogger.debug(`>>> Entering createQuickPick(extension=${extension})`);
			const session: ExtHostQuickPick<T> = new ExtHostQuickPick(extension, () => this._sessions.delete(session._id));
			this._sessions.set(session._id, session);
			consoleObservableLogger.debug(`<<< Exiting createQuickPick(extension=${extension})`);
			return session;
		}

		createInputBox(extension: IExtensionDescription): InputBox {
			consoleObservableLogger.debug(`>>> Entering createInputBox(extension=${extension})`);
			const session: ExtHostInputBox = new ExtHostInputBox(extension, () => this._sessions.delete(session._id));
			this._sessions.set(session._id, session);
			consoleObservableLogger.debug(`<<< Exiting createInputBox(extension=${extension})`);
			return session;
		}

		$onDidChangeValue(sessionId: number, value: string): void {
			const session = this._sessions.get(sessionId);
			session?._fireDidChangeValue(value);
		}

		$onDidAccept(sessionId: number): void {
			const session = this._sessions.get(sessionId);
			session?._fireDidAccept();
		}

		$onDidChangeActive(sessionId: number, handles: number[]): void {
			const session = this._sessions.get(sessionId);
			if (session instanceof ExtHostQuickPick) {
				session._fireDidChangeActive(handles);
			}
		}

		$onDidChangeSelection(sessionId: number, handles: number[]): void {
			const session = this._sessions.get(sessionId);
			if (session instanceof ExtHostQuickPick) {
				session._fireDidChangeSelection(handles);
			}
		}

		$onDidTriggerButton(sessionId: number, handle: number, checked?: boolean): void {
			const session = this._sessions.get(sessionId);
			session?._fireDidTriggerButton(handle, checked);
		}

		$onDidTriggerItemButton(sessionId: number, itemHandle: number, buttonHandle: number, checked?: boolean): void {
			const session = this._sessions.get(sessionId);
			if (session instanceof ExtHostQuickPick) {
				session._fireDidTriggerItemButton(itemHandle, buttonHandle, checked);
			}
		}

		$onDidHide(sessionId: number): void {
			const session = this._sessions.get(sessionId);
			session?._fireDidHide();
		}
	}

	class ExtHostQuickInput implements QuickInput {

		private static _nextId = 1;
		_id = ExtHostQuickPick._nextId++;

		private _title: string | undefined;
		private _steps: number | undefined;
		private _totalSteps: number | undefined;
		private _visible = false;
		private _expectingHide = false;
		private _enabled = true;
		private _busy = false;
		private _ignoreFocusOut = true;
		private _value = '';
		private _valueSelection: readonly [number, number] | undefined = undefined;
		private _placeholder: string | undefined;
		private _buttons: QuickInputButton[] = [];
		private _handlesToButtons = new Map<number, QuickInputButton>();
		private readonly _onDidAcceptEmitter = new Emitter<void>();
		private readonly _onDidChangeValueEmitter = new Emitter<string>();
		private readonly _onDidTriggerButtonEmitter = new Emitter<QuickInputButton>();
		private readonly _onDidHideEmitter = new Emitter<void>();
		private _updateTimeout: Timeout | undefined;
		private _pendingUpdate: TransferQuickInput = { id: this._id };

		private _disposed = false;
		protected _disposables: IDisposable[] = [
			this._onDidTriggerButtonEmitter,
			this._onDidHideEmitter,
			this._onDidAcceptEmitter,
			this._onDidChangeValueEmitter
		];

		constructor(protected _extension: IExtensionDescription, private _onDidDispose: () => void) {
		}

		get title() {
			consoleObservableLogger.debug('>>> Entering title()');
			consoleObservableLogger.debug(`title(title=${title}): this._title → ${this._title}`);
			return this._title;
		}

		set title(title: string | undefined) {
			this._title = title;
			this.update({ title });
		}

		get step() {
			consoleObservableLogger.debug('>>> Entering step()');
			consoleObservableLogger.debug(`step(step=${step}): this._steps → ${this._steps}`);
			return this._steps;
		}

		set step(step: number | undefined) {
			this._steps = step;
			this.update({ step });
		}

		get totalSteps() {
			consoleObservableLogger.debug('>>> Entering totalSteps()');
			consoleObservableLogger.debug(`totalSteps(totalSteps=${totalSteps}): this._totalSteps → ${this._totalSteps}`);
			return this._totalSteps;
		}

		set totalSteps(totalSteps: number | undefined) {
			this._totalSteps = totalSteps;
			this.update({ totalSteps });
		}

		get enabled() {
			consoleObservableLogger.debug('>>> Entering enabled()');
			consoleObservableLogger.debug(`enabled(enabled=${enabled}): this._enabled → ${this._enabled}`);
			return this._enabled;
		}

		set enabled(enabled: boolean) {
			this._enabled = enabled;
			this.update({ enabled });
		}

		get busy() {
			consoleObservableLogger.debug('>>> Entering busy()');
			consoleObservableLogger.debug(`busy(busy=${busy}): this._busy → ${this._busy}`);
			return this._busy;
		}

		set busy(busy: boolean) {
			this._busy = busy;
			this.update({ busy });
		}

		get ignoreFocusOut() {
			consoleObservableLogger.debug('>>> Entering ignoreFocusOut()');
			consoleObservableLogger.debug(`ignoreFocusOut(ignoreFocusOut=${ignoreFocusOut}): this._ignoreFocusOut → ${this._ignoreFocusOut}`);
			return this._ignoreFocusOut;
		}

		set ignoreFocusOut(ignoreFocusOut: boolean) {
			this._ignoreFocusOut = ignoreFocusOut;
			this.update({ ignoreFocusOut });
		}

		get value() {
			consoleObservableLogger.debug('>>> Entering value()');
			consoleObservableLogger.debug(`value(value=${value}): this._value → ${this._value}`);
			return this._value;
		}

		set value(value: string) {
			this._value = value;
			this.update({ value });
		}

		get valueSelection() {
			consoleObservableLogger.debug('>>> Entering valueSelection()');
			consoleObservableLogger.debug(`valueSelection(valueSelection=${valueSelection}): this._valueSelection → ${this._valueSelection}`);
			return this._valueSelection;
		}

		set valueSelection(valueSelection: readonly [number, number] | undefined) {
			this._valueSelection = valueSelection;
			this.update({ valueSelection });
		}

		get placeholder() {
			consoleObservableLogger.debug('>>> Entering placeholder()');
			consoleObservableLogger.debug(`placeholder(placeholder=${placeholder}): this._placeholder → ${this._placeholder}`);
			return this._placeholder;
		}

		set placeholder(placeholder: string | undefined) {
			this._placeholder = placeholder;
			this.update({ placeholder });
		}

		onDidChangeValue = this._onDidChangeValueEmitter.event;

		onDidAccept = this._onDidAcceptEmitter.event;

		get buttons() {
			consoleObservableLogger.debug('>>> Entering buttons()');
			consoleObservableLogger.debug('<<< Exiting buttons()');
			return this._buttons;
		}

		set buttons(buttons: QuickInputButton[]) {
			this._buttons = buttons.slice();
			this._handlesToButtons.clear();
			buttons.forEach((button, i) => {
				const handle = button === QuickInputButtons.Back ? -1 : i;
				this._handlesToButtons.set(handle, button);
			});
			this.update({
				buttons: buttons.map<TransferQuickInputButton>((button, i) => {
					return {
						iconPathDto: IconPath.from(button.iconPath),
						tooltip: button.tooltip,
						handle: button === QuickInputButtons.Back ? -1 : i,
						location: typeof button.location === 'number' ? button.location : undefined,
						toggle: typeof button.toggle === 'object' && typeof button.toggle.checked === 'boolean' ? { checked: button.toggle.checked } : undefined,
					};
				})
			});
		}

		onDidTriggerButton = this._onDidTriggerButtonEmitter.event;

		show(): void {
			consoleObservableLogger.debug('>>> Entering show()');
			this._visible = true;
			this._expectingHide = true;
			this.update({ visible: true });
			consoleObservableLogger.debug(`show(): this._visible → ${this._visible}`);
		}

		hide(): void {
			consoleObservableLogger.debug('>>> Entering hide()');
			this._visible = false;
			this.update({ visible: false });
			consoleObservableLogger.debug(`hide(): this._visible → ${this._visible}`);
		}

		onDidHide = this._onDidHideEmitter.event;

		_fireDidAccept() {
			consoleObservableLogger.debug('>>> Entering _fireDidAccept()');
			this._onDidAcceptEmitter.fire();
			consoleObservableLogger.debug('<<< Exiting _fireDidAccept()');
		}

		_fireDidChangeValue(value: string) {
			consoleObservableLogger.debug(`>>> Entering _fireDidChangeValue(value=${value})`);
			this._value = value;
			this._onDidChangeValueEmitter.fire(value);
			consoleObservableLogger.debug(`_fireDidChangeValue(value=${value}): this._value → ${this._value}`);
		}

		_fireDidTriggerButton(handle: number, checked?: boolean) {
			consoleObservableLogger.debug(`>>> Entering _fireDidTriggerButton(handle=${handle},checked=${checked})`);
			const button = this._handlesToButtons.get(handle);
			if (button) {
				consoleObservableLogger.debug(`_fireDidTriggerButton(handle=${handle},checked=${checked}): button → ${button}`);
				if (checked !== undefined && button.toggle) {
					button.toggle.checked = checked;
				}
				this._onDidTriggerButtonEmitter.fire(button);
				consoleObservableLogger.debug(`<<< Exiting _fireDidTriggerButton(handle=${handle},checked=${checked})`);
			}
		}

		_fireDidHide() {
			consoleObservableLogger.debug('>>> Entering _fireDidHide()');
			if (this._expectingHide) {
				// if this._visible is true, it means that .show() was called between
				// .hide() and .onDidHide. To ensure the correct number of onDidHide events
				// are emitted, we set this._expectingHide to this value so that
				// the next time .hide() is called, we can emit the event again.
				// Example:
				// .show() -> .hide() -> .show() -> .hide() should emit 2 onDidHide events.
				// .show() -> .hide() -> .hide() should emit 1 onDidHide event.
				// Fixes #135747
				this._expectingHide = this._visible;
				this._onDidHideEmitter.fire();
				consoleObservableLogger.debug(`_fireDidHide(): this._expectingHide → ${this._expectingHide}`);
			}
		}

		dispose(): void {
			if (this._disposed) {
				consoleObservableLogger.debug('>>> Entering dispose()');
				consoleObservableLogger.debug('<<< Exiting dispose()');
				return;
			}
			this._disposed = true;
			this._fireDidHide();
			consoleObservableLogger.debug(`dispose(): this._disposed → ${this._disposed}`);
			this._disposables = dispose(this._disposables);
			if (this._updateTimeout) {
				clearTimeout(this._updateTimeout);
				this._updateTimeout = undefined;
			}
			this._onDidDispose();
			consoleObservableLogger.debug(`dispose(): this._updateTimeout → ${this._updateTimeout}`);
			proxy.$dispose(this._id);
		}

		protected update(properties: Record<string, unknown>): void {
			if (this._disposed) {
				consoleObservableLogger.debug(`>>> Entering update(properties=${properties})`);
				consoleObservableLogger.debug(`<<< Exiting update(properties=${properties})`);
				return;
			}
			for (const key of Object.keys(properties)) {
				const value = properties[key];
				this._pendingUpdate[key] = value === undefined ? null : value;
			}

			if ('visible' in this._pendingUpdate) {
				if (this._updateTimeout) {
					clearTimeout(this._updateTimeout);
					this._updateTimeout = undefined;
				}
				this.dispatchUpdate();
			} else if (this._visible && !this._updateTimeout) {
				// Defer the update so that multiple changes to setters don't cause a redraw each
				this._updateTimeout = setTimeout(() => {
					this._updateTimeout = undefined;
					this.dispatchUpdate();
				}, 0);
			}
		}

		private dispatchUpdate() {
			consoleObservableLogger.debug('>>> Entering dispatchUpdate()');
			proxy.$createOrUpdate(this._pendingUpdate);
			this._pendingUpdate = { id: this._id };
			consoleObservableLogger.debug(`dispatchUpdate(): this._pendingUpdate → ${this._pendingUpdate}`);
		}
	}

	class ExtHostQuickPick<T extends QuickPickItem> extends ExtHostQuickInput implements QuickPick<T> {

		private _items: T[] = [];
		private _handlesToItems = new Map<number, T>();
		private _itemsToHandles = new Map<T, number>();
		private _canSelectMany = false;
		private _matchOnDescription = true;
		private _matchOnDetail = true;
		private _sortByLabel = true;
		private _keepScrollPosition = false;
		private _activeItems: T[] = [];
		private _prompt: string | undefined;
		private readonly _onDidChangeActiveEmitter = new Emitter<T[]>();
		private _selectedItems: T[] = [];
		private readonly _onDidChangeSelectionEmitter = new Emitter<T[]>();
		private readonly _onDidTriggerItemButtonEmitter = new Emitter<QuickPickItemButtonEvent<T>>();

		constructor(extension: IExtensionDescription, onDispose: () => void) {
			super(extension, onDispose);
			this._disposables.push(
				this._onDidChangeActiveEmitter,
				this._onDidChangeSelectionEmitter,
				this._onDidTriggerItemButtonEmitter
			);
			this.update({ type: 'quickPick' });
		}

		get items() {
			consoleObservableLogger.debug('>>> Entering items()');
			consoleObservableLogger.debug('<<< Exiting items()');
			return this._items;
		}

		set items(items: T[]) {
			consoleObservableLogger.debug(`>>> Entering items(items=${items})`);
			this._items = items.slice();
			this._handlesToItems.clear();
			this._itemsToHandles.clear();
			items.forEach((item, i) => {
				this._handlesToItems.set(i, item);
				this._itemsToHandles.set(item, i);
			});

			const pickItems: TransferQuickPickItemOrSeparator[] = [];
			for (let handle = 0; handle < items.length; handle++) {
				const item = items[handle];
				if (item.kind === QuickPickItemKind.Separator) {
					pickItems.push({ type: 'separator', label: item.label });
				} else {
					if (item.tooltip) {
						checkProposedApiEnabled(this._extension, 'quickPickItemTooltip');
					}

					pickItems.push({
						handle,
						label: item.label,
						iconPathDto: IconPath.from(item.iconPath),
						description: item.description,
						detail: item.detail,
						picked: item.picked,
						alwaysShow: item.alwaysShow,
						tooltip: MarkdownString.fromStrict(item.tooltip),
						resourceUri: item.resourceUri,
						buttons: item.buttons?.map<TransferQuickInputButton>((button, i) => {
							return {
								iconPathDto: IconPath.from(button.iconPath),
								tooltip: button.tooltip,
								handle: i,
								toggle:
									typeof button.toggle === 'object' && typeof button.toggle.checked === 'boolean'
										? { checked: button.toggle.checked }
										: undefined,
							};
						}),
					});
				}
			}

			this.update({
				items: pickItems,
			});
		}

		get canSelectMany() {
			consoleObservableLogger.debug('>>> Entering canSelectMany()');
			consoleObservableLogger.debug(`canSelectMany(canSelectMany=${canSelectMany}): this._canSelectMany → ${this._canSelectMany}`);
			return this._canSelectMany;
		}

		set canSelectMany(canSelectMany: boolean) {
			this._canSelectMany = canSelectMany;
			this.update({ canSelectMany });
		}

		get matchOnDescription() {
			consoleObservableLogger.debug('>>> Entering matchOnDescription()');
			consoleObservableLogger.debug(`matchOnDescription(matchOnDescription=${matchOnDescription}): this._matchOnDescription → ${this._matchOnDescription}`);
			return this._matchOnDescription;
		}

		set matchOnDescription(matchOnDescription: boolean) {
			this._matchOnDescription = matchOnDescription;
			this.update({ matchOnDescription });
		}

		get matchOnDetail() {
			consoleObservableLogger.debug('>>> Entering matchOnDetail()');
			consoleObservableLogger.debug(`matchOnDetail(matchOnDetail=${matchOnDetail}): this._matchOnDetail → ${this._matchOnDetail}`);
			return this._matchOnDetail;
		}

		set matchOnDetail(matchOnDetail: boolean) {
			this._matchOnDetail = matchOnDetail;
			this.update({ matchOnDetail });
		}

		get sortByLabel() {
			consoleObservableLogger.debug('>>> Entering sortByLabel()');
			consoleObservableLogger.debug(`sortByLabel(sortByLabel=${sortByLabel}): this._sortByLabel → ${this._sortByLabel}`);
			return this._sortByLabel;
		}

		set sortByLabel(sortByLabel: boolean) {
			this._sortByLabel = sortByLabel;
			this.update({ sortByLabel });
		}

		get keepScrollPosition() {
			consoleObservableLogger.debug('>>> Entering keepScrollPosition()');
			consoleObservableLogger.debug(`keepScrollPosition(keepScrollPosition=${keepScrollPosition}): this._keepScrollPosition → ${this._keepScrollPosition}`);
			return this._keepScrollPosition;
		}

		set keepScrollPosition(keepScrollPosition: boolean) {
			this._keepScrollPosition = keepScrollPosition;
			this.update({ keepScrollPosition });
		}

		get prompt() {
			consoleObservableLogger.debug('>>> Entering prompt()');
			consoleObservableLogger.debug(`prompt(prompt=${prompt}): this._prompt → ${this._prompt}`);
			return this._prompt;
		}

		set prompt(prompt: string | undefined) {
			this._prompt = prompt;
			this.update({ prompt });
		}

		get activeItems() {
			consoleObservableLogger.debug('>>> Entering activeItems()');
			consoleObservableLogger.debug('<<< Exiting activeItems()');
			return this._activeItems;
		}

		set activeItems(activeItems: T[]) {
			this._activeItems = activeItems.filter(item => this._itemsToHandles.has(item));
			this.update({ activeItems: this._activeItems.map(item => this._itemsToHandles.get(item)) });
		}

		onDidChangeActive = this._onDidChangeActiveEmitter.event;

		get selectedItems() {
			consoleObservableLogger.debug('>>> Entering selectedItems()');
			consoleObservableLogger.debug('<<< Exiting selectedItems()');
			return this._selectedItems;
		}

		set selectedItems(selectedItems: T[]) {
			this._selectedItems = selectedItems.filter(item => this._itemsToHandles.has(item));
			this.update({ selectedItems: this._selectedItems.map(item => this._itemsToHandles.get(item)) });
		}

		onDidChangeSelection = this._onDidChangeSelectionEmitter.event;

		_fireDidChangeActive(handles: number[]) {
			consoleObservableLogger.debug(`>>> Entering _fireDidChangeActive(handles=${handles})`);
			const items = coalesce(handles.map(handle => this._handlesToItems.get(handle)));
			this._activeItems = items;
			this._onDidChangeActiveEmitter.fire(items);
		}

		_fireDidChangeSelection(handles: number[]) {
			consoleObservableLogger.debug(`>>> Entering _fireDidChangeSelection(handles=${handles})`);
			const items = coalesce(handles.map(handle => this._handlesToItems.get(handle)));
			this._selectedItems = items;
			this._onDidChangeSelectionEmitter.fire(items);
			consoleObservableLogger.debug(`_fireDidChangeSelection(handles=${handles}): this._selectedItems → ${this._selectedItems}`);
		}

		onDidTriggerItemButton = this._onDidTriggerItemButtonEmitter.event;

		_fireDidTriggerItemButton(itemHandle: number, buttonHandle: number, checked?: boolean) {
			consoleObservableLogger.debug(`>>> Entering _fireDidTriggerItemButton(itemHandle=${itemHandle},buttonHandle=${buttonHandle},checked=${checked})`);
			const item = this._handlesToItems.get(itemHandle)!;
			if (!item || !item.buttons || !item.buttons.length) {
				consoleObservableLogger.debug(`_fireDidTriggerItemButton(itemHandle=${itemHandle},buttonHandle=${buttonHandle},checked=${checked}): item → ${item}`);
				return;
			}
			const button = item.buttons[buttonHandle];
			if (button) {
				if (checked !== undefined && button.toggle) {
					button.toggle.checked = checked;
				}
				this._onDidTriggerItemButtonEmitter.fire({
					button,
					item
				});
			}
			consoleObservableLogger.debug(`<<< Exiting _fireDidTriggerItemButton(itemHandle=${itemHandle},buttonHandle=${buttonHandle},checked=${checked})`);
		}
	}

	class ExtHostInputBox extends ExtHostQuickInput implements InputBox {

		private _password = false;
		private _prompt: string | undefined;
		private _validationMessage: string | InputBoxValidationMessage | undefined;

		constructor(extension: IExtensionDescription, onDispose: () => void) {
			super(extension, onDispose);
			this.update({ type: 'inputBox' });
		}

		get password() {
			consoleObservableLogger.debug('>>> Entering password()');
			return this._password;
		}

		set password(password: boolean) {
			this._password = password;
			this.update({ password });
		}

		get prompt() {
			return this._prompt;
		}

		set prompt(prompt: string | undefined) {
			this._prompt = prompt;
			this.update({ prompt });
		}

		get validationMessage() {
			consoleObservableLogger.debug('>>> Entering validationMessage()');
			consoleObservableLogger.debug('<<< Exiting validationMessage()');
			return this._validationMessage;
		}

		set validationMessage(validationMessage: string | InputBoxValidationMessage | undefined) {
			this._validationMessage = validationMessage;
			if (!validationMessage) {
				this.update({ validationMessage: undefined, severity: Severity.Ignore });
			} else if (typeof validationMessage === 'string') {
				this.update({ validationMessage, severity: Severity.Error });
			} else {
				this.update({ validationMessage: validationMessage.message, severity: validationMessage.severity ?? Severity.Error });
			}
		}
	}

	consoleObservableLogger.debug(`<<< Exiting createExtHostQuickOpen(mainContext=${mainContext},workspace=${workspace},commands=${commands})`);
	return new ExtHostQuickOpenImpl(workspace, commands);
}
