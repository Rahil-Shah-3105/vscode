consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ServicesAccessor } from '../../../../editor/browser/editorExtensions.js';
import { localize, localize2 } from '../../../../nls.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { SideBySideEditor } from '../../../browser/parts/editor/sideBySideEditor.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IEditorPane, IEditorPaneScrollPosition, isEditorPaneWithScrolling } from '../../../common/editor.js';
import { ReentrancyBarrier } from '../../../../base/common/controlFlow.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';

export class SyncScroll extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.syncScrolling';

	private readonly paneInitialScrollTop = new Map<IEditorPane, IEditorPaneScrollPosition | undefined>();

	private readonly syncScrollDispoasbles = this._register(new DisposableStore());
	private readonly paneDisposables = this._register(new DisposableStore());

	private readonly statusBarEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	private isActive: boolean = false;

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IStatusbarService private readonly statusbarService: IStatusbarService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editorService=${editorService},statusbarService=${statusbarService})`);

		this.registerActions();
	}

	private registerActiveListeners(): void {
		consoleObservableLogger.debug('>>> Entering registerActiveListeners()');
		this.syncScrollDispoasbles.add(this.editorService.onDidVisibleEditorsChange(() => this.trackVisiblePanes()));
		consoleObservableLogger.debug('<<< Exiting registerActiveListeners()');
	}

	private activate(): void {
		consoleObservableLogger.debug('>>> Entering activate()');
		this.registerActiveListeners();

		this.trackVisiblePanes();
		consoleObservableLogger.debug('<<< Exiting activate()');
	}

	toggle(): void {
		if (this.isActive) {
			consoleObservableLogger.debug('>>> Entering toggle()');
			consoleObservableLogger.debug('<<< Exiting toggle()');
			this.deactivate();
		} else {
			this.activate();
		}

		this.isActive = !this.isActive;

		consoleObservableLogger.debug(`toggle(): this.isActive → ${this.isActive}`);
		this.toggleStatusbarItem(this.isActive);
	}

	// makes sure that the onDidEditorPaneScroll is not called multiple times for the same event
	private _reentrancyBarrier = new ReentrancyBarrier();

	private trackVisiblePanes(): void {
		this.paneDisposables.clear();
		this.paneInitialScrollTop.clear();

		for (const pane of this.getAllVisiblePanes()) {
		consoleObservableLogger.debug('>>> Entering trackVisiblePanes()');

			if (!isEditorPaneWithScrolling(pane)) {
				continue;
			}

			this.paneInitialScrollTop.set(pane, pane.getScrollPosition());
			this.paneDisposables.add(pane.onDidChangeScroll(() =>
				this._reentrancyBarrier.runExclusivelyOrSkip(() => {
					this.onDidEditorPaneScroll(pane);
				})
			));
			consoleObservableLogger.debug('<<< Exiting trackVisiblePanes()');
		}
	}

	private onDidEditorPaneScroll(scrolledPane: IEditorPane) {
	consoleObservableLogger.debug(`>>> Entering onDidEditorPaneScroll(scrolledPane=${scrolledPane})`);

		const scrolledPaneInitialOffset = this.paneInitialScrollTop.get(scrolledPane);
		consoleObservableLogger.debug(`onDidEditorPaneScroll(scrolledPane=${scrolledPane}): scrolledPaneInitialOffset → ${scrolledPaneInitialOffset}`);
		if (scrolledPaneInitialOffset === undefined) {
			throw new Error('Scrolled pane not tracked');
		}

		if (!isEditorPaneWithScrolling(scrolledPane)) {
			throw new Error('Scrolled pane does not support scrolling');
		}

		const scrolledPaneCurrentPosition = scrolledPane.getScrollPosition();
		consoleObservableLogger.debug(`onDidEditorPaneScroll(scrolledPane=${scrolledPane}): scrolledPaneCurrentPosition → ${scrolledPaneCurrentPosition}`);
		const scrolledFromInitial = {
			scrollTop: scrolledPaneCurrentPosition.scrollTop - scrolledPaneInitialOffset.scrollTop,
			scrollLeft: scrolledPaneCurrentPosition.scrollLeft !== undefined && scrolledPaneInitialOffset.scrollLeft !== undefined ? scrolledPaneCurrentPosition.scrollLeft - scrolledPaneInitialOffset.scrollLeft : undefined,
		};

		for (const pane of this.getAllVisiblePanes()) {
			if (pane === scrolledPane) {
				continue;
			}

			if (!isEditorPaneWithScrolling(pane)) {
				continue;
			}

			const initialOffset = this.paneInitialScrollTop.get(pane);
			consoleObservableLogger.debug(`onDidEditorPaneScroll(scrolledPane=${scrolledPane}): initialOffset → ${initialOffset}`);
			if (initialOffset === undefined) {
				throw new Error('Could not find initial offset for pane');
			}

			const currentPanePosition = pane.getScrollPosition();
			consoleObservableLogger.debug(`onDidEditorPaneScroll(scrolledPane=${scrolledPane}): currentPanePosition → ${currentPanePosition}`);
			const newPaneScrollPosition = {
				scrollTop: initialOffset.scrollTop + scrolledFromInitial.scrollTop,
				scrollLeft: initialOffset.scrollLeft !== undefined && scrolledFromInitial.scrollLeft !== undefined ? initialOffset.scrollLeft + scrolledFromInitial.scrollLeft : undefined,
			};

			if (currentPanePosition.scrollTop === newPaneScrollPosition.scrollTop && currentPanePosition.scrollLeft === newPaneScrollPosition.scrollLeft) {
				continue;
			}

			pane.setScrollPosition(newPaneScrollPosition);
			consoleObservableLogger.debug(`<<< Exiting onDidEditorPaneScroll(scrolledPane=${scrolledPane})`);
		}
	}

	private getAllVisiblePanes(): IEditorPane[] {
		const panes: IEditorPane[] = [];

		for (const pane of this.editorService.visibleEditorPanes) {
		consoleObservableLogger.debug('>>> Entering getAllVisiblePanes()');

			if (pane instanceof SideBySideEditor) {
				const primaryPane = pane.getPrimaryEditorPane();
				consoleObservableLogger.debug(`getAllVisiblePanes(): primaryPane → ${primaryPane}`);
				const secondaryPane = pane.getSecondaryEditorPane();
				consoleObservableLogger.debug(`getAllVisiblePanes(): secondaryPane → ${secondaryPane}`);
				if (primaryPane) {
					panes.push(primaryPane);
				}
				if (secondaryPane) {
					panes.push(secondaryPane);
				}
				continue;
			}

			panes.push(pane);
		}

		consoleObservableLogger.debug('<<< Exiting getAllVisiblePanes()');
		return panes;
	}

	private deactivate(): void {
		consoleObservableLogger.debug('>>> Entering deactivate()');
		this.paneDisposables.clear();
		this.syncScrollDispoasbles.clear();
		this.paneInitialScrollTop.clear();
		consoleObservableLogger.debug('<<< Exiting deactivate()');
	}

	// Actions & Commands

	private toggleStatusbarItem(active: boolean): void {
		if (active) {
			consoleObservableLogger.debug(`>>> Entering toggleStatusbarItem(active=${active})`);
			if (!this.statusBarEntry.value) {
				const text = localize('mouseScrolllingLocked', 'Scrolling Locked');
				consoleObservableLogger.debug(`toggleStatusbarItem(active=${active}): text → ${text}`);
				const tooltip = localize('mouseLockScrollingEnabled', 'Lock Scrolling Enabled');
				this.statusBarEntry.value = this.statusbarService.addEntry({
					name: text,
					text,
					tooltip,
					ariaLabel: text,
					command: {
						id: 'workbench.action.toggleLockedScrolling',
						title: ''
					},
					kind: 'prominent',
					showInAllWindows: true
				}, 'status.scrollLockingEnabled', StatusbarAlignment.RIGHT, 102);
			consoleObservableLogger.debug(`<<< Exiting toggleStatusbarItem(active=${active})`);
			}
		} else {
			this.statusBarEntry.clear();
		}
	}

	private registerActions() {
		consoleObservableLogger.debug('>>> Entering registerActions()');
		const $this = this;
		this._register(registerAction2(class extends Action2 {
			constructor() {
				super({
					id: 'workbench.action.toggleLockedScrolling',
					title: {
						...localize2('toggleLockedScrolling', "Toggle Locked Scrolling Across Editors"),
						mnemonicTitle: localize({ key: 'miToggleLockedScrolling', comment: ['&& denotes a mnemonic'] }, "Locked Scrolling"),
					},
					category: Categories.View,
					f1: true,
					metadata: {
						description: localize('synchronizeScrolling', "Synchronize Scrolling Editors"),
					}
				});
				consoleObservableLogger.debug('<<< Exiting constructor()');
			}

			run(): void {
				consoleObservableLogger.debug('>>> Entering run()');
				$this.toggle();
				consoleObservableLogger.debug('<<< Exiting run()');
				consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			}
		}));
		this._register(registerAction2(class extends Action2 {
			constructor() {
				super({
					id: 'workbench.action.holdLockedScrolling',
					title: {
						...localize2('holdLockedScrolling', "Hold Locked Scrolling Across Editors"),
						mnemonicTitle: localize({ key: 'miHoldLockedScrolling', comment: ['&& denotes a mnemonic'] }, "Locked Scrolling"),
					},
					category: Categories.View,
				});
			}

			run(accessor: ServicesAccessor): void {
				const keybindingService = accessor.get(IKeybindingService);
				consoleObservableLogger.debug(`run(accessor=${accessor}): keybindingService → ${keybindingService}`);

				// Enable Sync Scrolling while pressed
				$this.toggle();

				const holdMode = keybindingService.enableKeybindingHoldMode('workbench.action.holdLockedScrolling');
				consoleObservableLogger.debug(`run(accessor=${accessor}): holdMode → ${holdMode}`);
				if (!holdMode) {
					return;
				}

				holdMode.finally(() => {
					$this.toggle();
				});
			}
		}));
		consoleObservableLogger.debug('<<< Exiting registerActions()');
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.deactivate();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
