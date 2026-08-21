consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { autorun, IReader, observableValue } from '../../../../base/common/observable.js';
import { setTimeout0 } from '../../../../base/common/platform.js';
import { localize } from '../../../../nls.js';
import { IQuickTree, IQuickTreeItem, IQuickTreeItemButtonEvent, QuickInputType, QuickPickFocus } from '../../common/quickInput.js';
import { QuickInput, QuickInputUI, Visibilities } from '../quickInput.js';
import { getParentNodeState } from './quickInputTree.js';

// Contains the API

export class QuickTree<T extends IQuickTreeItem> extends QuickInput implements IQuickTree<T> {
	private static readonly DEFAULT_ARIA_LABEL = localize('quickInputBox.ariaLabel', "Type to narrow down results.");

	readonly type = QuickInputType.QuickTree;

	private readonly _value = observableValue('value', '');
	private readonly _ariaLabel = observableValue<string | undefined>('ariaLabel', undefined);
	private readonly _placeholder = observableValue<string | undefined>('placeholder', undefined);
	private readonly _matchOnDescription = observableValue('matchOnDescription', false);
	private readonly _matchOnLabel = observableValue('matchOnLabel', true);
	private readonly _sortByLabel = observableValue('sortByLabel', true);
	private readonly _activeItems = observableValue<readonly T[]>('activeItems', []);
	private readonly _itemTree = observableValue<ReadonlyArray<T>>('itemTree', []);

	readonly onDidChangeValue = Event.fromObservable(this._value, this._store);
	readonly onDidChangeActive = Event.fromObservable(this._activeItems, this._store);

	private readonly _onDidChangeCheckedLeafItems = this._register(new Emitter<T[]>());
	readonly onDidChangeCheckedLeafItems: Event<T[]> = this._onDidChangeCheckedLeafItems.event;

	private readonly _onDidChangeCheckboxState = this._register(new Emitter<T>());
	readonly onDidChangeCheckboxState: Event<T> = this._onDidChangeCheckboxState.event;

	private readonly _onDidAcceptEmitter = this._register(new Emitter<void>());
	readonly onDidAccept: Event<void>;

	constructor(ui: QuickInputUI) {
		super(ui);
		consoleObservableLogger.debug(`>>> Entering constructor(ui=${ui})`);
		this.onDidAccept = Event.any(ui.onDidAccept, this._onDidAcceptEmitter.event);
		this._registerAutoruns();
		this._register(ui.tree.onDidChangeCheckedLeafItems(e => this._onDidChangeCheckedLeafItems.fire(e as T[])));
		this._register(ui.tree.onDidChangeCheckboxState(e => this._onDidChangeCheckboxState.fire(e.item as T)));
		// Sync active items with tree focus changes
		this._register(ui.tree.tree.onDidChangeFocus(e => {
			this._activeItems.set(ui.tree.getActiveItems() as T[], undefined);
			consoleObservableLogger.debug(`<<< Exiting constructor(ui=${ui})`);
		}));
	}

	get value(): string { return this._value.get(); }
	set value(value: string) { this._value.set(value, undefined); }

	get ariaLabel(): string | undefined { return this._ariaLabel.get(); }
	set ariaLabel(ariaLabel: string | undefined) { this._ariaLabel.set(ariaLabel, undefined); }

	get placeholder(): string | undefined { return this._placeholder.get(); }
	set placeholder(placeholder: string | undefined) { this._placeholder.set(placeholder, undefined); }

	get matchOnDescription(): boolean { return this._matchOnDescription.get(); }
	set matchOnDescription(matchOnDescription: boolean) { this._matchOnDescription.set(matchOnDescription, undefined); }

	get matchOnLabel(): boolean { return this._matchOnLabel.get(); }
	set matchOnLabel(matchOnLabel: boolean) { this._matchOnLabel.set(matchOnLabel, undefined); }

	get sortByLabel(): boolean { return this._sortByLabel.get(); }
	set sortByLabel(sortByLabel: boolean) { this._sortByLabel.set(sortByLabel, undefined); }

	get activeItems(): readonly T[] { return this._activeItems.get(); }
	set activeItems(activeItems: readonly T[]) { this._activeItems.set(activeItems, undefined); }

	get itemTree(): ReadonlyArray<Readonly<T>> { return this._itemTree.get(); }

	get onDidTriggerItemButton(): Event<IQuickTreeItemButtonEvent<T>> {
		// Is there a cleaner way to avoid the `as` cast here?
		return this.ui.tree.onDidTriggerButton as Event<IQuickTreeItemButtonEvent<T>>;
	}

	// TODO: Fix the any casting
	// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
	get checkedLeafItems(): readonly T[] { return this.ui.tree.getCheckedLeafItems() as any as readonly T[]; }

	setItemTree(itemTree: T[]): void {
		consoleObservableLogger.debug(`>>> Entering setItemTree(itemTree=${itemTree})`);
		this._itemTree.set(itemTree, undefined);
		consoleObservableLogger.debug(`<<< Exiting setItemTree(itemTree=${itemTree})`);
	}

	getParent(element: T): T | undefined {
		consoleObservableLogger.debug(`>>> Entering getParent(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting getParent(element=${element})`);
		return this.ui.tree.tree.getParentElement(element) as T ?? undefined;
	}

	expand(element: T): void {
		consoleObservableLogger.debug(`>>> Entering expand(element=${element})`);
		this.ui.tree.tree.expand(element);
		consoleObservableLogger.debug(`<<< Exiting expand(element=${element})`);
	}
	collapse(element: T): void {
		consoleObservableLogger.debug(`>>> Entering collapse(element=${element})`);
		this.ui.tree.tree.collapse(element);
		consoleObservableLogger.debug(`<<< Exiting collapse(element=${element})`);
	}
	isCollapsed(element: T): boolean {
		consoleObservableLogger.debug(`>>> Entering isCollapsed(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting isCollapsed(element=${element})`);
		return this.ui.tree.tree.isCollapsed(element);
	}
	focusOnInput(): void {
		consoleObservableLogger.debug('>>> Entering focusOnInput()');
		this.ui.inputBox.setFocus();
		consoleObservableLogger.debug('<<< Exiting focusOnInput()');
	}

	reveal(element: T): void {
		consoleObservableLogger.debug(`>>> Entering reveal(element=${element})`);
		this.ui.tree.tree.reveal(element);
		this.ui.tree.tree.setFocus([element]);
		consoleObservableLogger.debug(`<<< Exiting reveal(element=${element})`);
	}

	override show() {
		consoleObservableLogger.debug('>>> Entering show()');
		if (!this.visible) {
			const visibilities: Visibilities = {
				title: !!this.title || !!this.step || !!this.titleButtons.length,
				description: !!this.description,
				checkAll: true,
				checkBox: true,
				inputBox: true,
				progressBar: true,
				visibleCount: true,
				count: true,
				ok: true,
				list: false,
				tree: true,
				message: !!this.validationMessage,
				customButton: false
			};
			this.ui.setVisibilities(visibilities);
			this.visibleDisposables.add(this.ui.inputBox.onDidChange(value => {
				this._value.set(value, undefined);
			}));
			this.visibleDisposables.add(this.ui.tree.onDidChangeCheckboxState((e) => {
				const checkAllState = getParentNodeState([...this.ui.tree.tree.getNode().children]);
				if (this.ui.checkAll.checked !== checkAllState) {
					this.ui.checkAll.checked = checkAllState;
				}
			}));
			this.visibleDisposables.add(this.ui.checkAll.onChange(_e => {
				const checked = this.ui.checkAll.checked;
				this.ui.tree.checkAll(checked);
			}));
			this.visibleDisposables.add(this.ui.tree.onDidChangeCheckedLeafItems(e => {
				this.ui.count.setCount(e.length);
			}));
		}
		super.show(); // TODO: Why have show() bubble up while update() trickles down?

		// Initial state
		// TODO@TylerLeonhardt: Without this setTimeout, the screen reader will not read out
		// the final count of checked items correctly. Investigate a better way
		// to do this. ref https://github.com/microsoft/vscode/issues/258617
		setTimeout0(() => this.ui.count.setCount(this.ui.tree.getCheckedLeafItems().length));
		const checkAllState = getParentNodeState([...this.ui.tree.tree.getNode().children]);
		consoleObservableLogger.debug(`show(): checkAllState → ${checkAllState}`);
		if (this.ui.checkAll.checked !== checkAllState) {
			this.ui.checkAll.checked = checkAllState;
			consoleObservableLogger.debug('<<< Exiting show()');
			consoleObservableLogger.debug('>>> Entering update()');
			consoleObservableLogger.debug('<<< Exiting update()');
		}
	}

	protected override update() {
		consoleObservableLogger.debug('>>> Entering update()');
		if (!this.visible) {
			return;
		}

		const visibilities: Visibilities = {
			title: !!this.title || !!this.step || !!this.titleButtons.length,
			description: !!this.description,
			checkAll: true,
			checkBox: true,
			inputBox: true,
			progressBar: true,
			visibleCount: true,
			count: true,
			ok: true,
			tree: true,
			message: !!this.validationMessage
		};
		this.ui.setVisibilities(visibilities);
		super.update();
	}

	_registerListeners(): void {
	consoleObservableLogger.debug('>>> Entering _registerListeners()');

	consoleObservableLogger.debug('<<< Exiting _registerListeners()');
	}

	// TODO: Move to using autoruns instead of update function
	_registerAutoruns(): void {
		this.registerVisibleAutorun(reader => {
			consoleObservableLogger.debug('>>> Entering _registerAutoruns()');
			const value = this._value.read(reader);
			this.ui.inputBox.value = value;
			consoleObservableLogger.debug(`_registerAutoruns(): value → ${value}`);
			consoleObservableLogger.debug('<<< Exiting _registerAutoruns()');
			this.ui.tree.filter(value);
		});
		this.registerVisibleAutorun(reader => {
			let ariaLabel = this._ariaLabel.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): ariaLabel → ${ariaLabel}`);
			if (!ariaLabel) {
				ariaLabel = this.placeholder || QuickTree.DEFAULT_ARIA_LABEL;
				// If we have a title, include it in the aria label.
				if (this.title) {
					ariaLabel += ` - ${this.title}`;
				}
			}
			if (this.ui.list.ariaLabel !== ariaLabel) {
				this.ui.list.ariaLabel = ariaLabel ?? null;
			}
			if (this.ui.inputBox.ariaLabel !== ariaLabel) {
				this.ui.inputBox.ariaLabel = ariaLabel ?? 'input';
			}
		});
		this.registerVisibleAutorun(reader => {
			const placeholder = this._placeholder.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): placeholder → ${placeholder}`);
			if (this.ui.inputBox.placeholder !== placeholder) {
				this.ui.inputBox.placeholder = placeholder ?? '';
			}
		});
		this.registerVisibleAutorun((reader) => {
			const matchOnLabel = this._matchOnLabel.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): matchOnLabel → ${matchOnLabel}`);
			const matchOnDescription = this._matchOnDescription.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): matchOnDescription → ${matchOnDescription}`);
			this.ui.tree.updateFilterOptions({ matchOnLabel, matchOnDescription });
		});
		this.registerVisibleAutorun((reader) => {
			const sortByLabel = this._sortByLabel.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): sortByLabel → ${sortByLabel}`);
			this.ui.tree.sortByLabel = sortByLabel;
		});
		this.registerVisibleAutorun((reader) => {
			const itemTree = this._itemTree.read(reader);
			consoleObservableLogger.debug(`_registerAutoruns(): itemTree → ${itemTree}`);
			this.ui.tree.setTreeData(itemTree);
		});
	}

	registerVisibleAutorun(fn: (reader: IReader) => void): void {
		this._register(autorun((reader) => {
			if (this._visible.read(reader)) {
				fn(reader);
			}
		}));
	}

	focus(focus: QuickPickFocus): void {
		consoleObservableLogger.debug(`>>> Entering focus(focus=${focus})`);
		this.ui.tree.focus(focus);
		// To allow things like space to check/uncheck items
		this.ui.tree.tree.domFocus();
		consoleObservableLogger.debug(`<<< Exiting focus(focus=${focus})`);
	}

	/**
	 * Programmatically accepts an item. Used internally for keyboard navigation.
	 * @param inBackground Whether you are accepting an item in the background and keeping the picker open.
	 */
	accept(_inBackground?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering accept(_inBackground=${_inBackground})`);
		this._onDidAcceptEmitter.fire();
		consoleObservableLogger.debug(`<<< Exiting accept(_inBackground=${_inBackground})`);
	}
}
