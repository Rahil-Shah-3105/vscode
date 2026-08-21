consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ActionViewItem } from '../../../../../../base/browser/ui/actionbar/actionViewItems.js';
import { Disposable, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { MenuWorkbenchToolBar, HiddenItemStrategy } from '../../../../../../platform/actions/browser/toolbar.js';
import { MenuId } from '../../../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../../../platform/instantiation/common/serviceCollection.js';
import { CellEditState, INotebookEditor } from '../../../../notebook/browser/notebookBrowser.js';
import { NotebookTextModel } from '../../../../notebook/common/model/notebookTextModel.js';
import { CellKind } from '../../../../notebook/common/notebookCommon.js';
import { IModifiedFileEntryChangeHunk } from '../../../common/editing/chatEditingService.js';
import { ICellDiffInfo } from './notebookCellChanges.js';


export class OverlayToolbarDecorator extends Disposable {

	private _timeout: Timeout | undefined = undefined;
	private readonly overlayDisposables = this._register(new DisposableStore());

	constructor(
		private readonly notebookEditor: INotebookEditor,
		private readonly notebookModel: NotebookTextModel,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IAccessibilitySignalService private readonly accessibilitySignalService: IAccessibilitySignalService,
	) {
		super();
	}

	decorate(changes: ICellDiffInfo[]) {
		consoleObservableLogger.debug(`>>> Entering decorate(changes=${changes})`);
		if (this._timeout !== undefined) {
			clearTimeout(this._timeout);
		}
		this._timeout = setTimeout(() => {
			this._timeout = undefined;
			this.createMarkdownPreviewToolbars(changes);
			consoleObservableLogger.debug(`decorate(changes=${changes}): this._timeout → ${this._timeout}`);
		}, 100);
		consoleObservableLogger.debug(`<<< Exiting decorate(changes=${changes})`);
	}

	private createMarkdownPreviewToolbars(changes: ICellDiffInfo[]) {
		consoleObservableLogger.debug(`>>> Entering createMarkdownPreviewToolbars(changes=${changes})`);
		this.overlayDisposables.clear();

		const accessibilitySignalService = this.accessibilitySignalService;
		consoleObservableLogger.debug(`createMarkdownPreviewToolbars(changes=${changes}): accessibilitySignalService → ${accessibilitySignalService}`);
		const editor = this.notebookEditor;
		for (const change of changes) {
			const cellViewModel = this.getCellViewModel(change);
			consoleObservableLogger.debug(`createMarkdownPreviewToolbars(changes=${changes}): cellViewModel → ${cellViewModel}`);

			if (!cellViewModel || cellViewModel.cellKind !== CellKind.Markup) {
				continue;
			}
			const toolbarContainer = document.createElement('div');
			consoleObservableLogger.debug(`createMarkdownPreviewToolbars(changes=${changes}): toolbarContainer → ${toolbarContainer}`);

			let overlayId: string | undefined = undefined;
			editor.changeCellOverlays((accessor) => {
				toolbarContainer.style.right = '44px';
				overlayId = accessor.addOverlay({
					cell: cellViewModel,
					domNode: toolbarContainer,
				});
			});

			const removeOverlay = () => {
				consoleObservableLogger.debug('>>> Entering removeOverlay()');
				editor.changeCellOverlays(accessor => {
					if (overlayId) {
						accessor.removeOverlay(overlayId);
						consoleObservableLogger.debug('<<< Exiting removeOverlay()');
					}
				});
			};

			this.overlayDisposables.add({ dispose: removeOverlay });

			const toolbar = document.createElement('div');
			consoleObservableLogger.debug(`createMarkdownPreviewToolbars(changes=${changes}): toolbar → ${toolbar}`);
			toolbarContainer.appendChild(toolbar);
			toolbar.className = 'chat-diff-change-content-widget';
			consoleObservableLogger.debug(`createMarkdownPreviewToolbars(changes=${changes}): toolbar.className → ${toolbar.className}`);
			toolbar.classList.add('hover'); // Show by default
			toolbar.style.position = 'relative';
			toolbar.style.top = '18px';
			toolbar.style.zIndex = '10';
			toolbar.style.display = cellViewModel.getEditState() === CellEditState.Editing ? 'none' : 'block';

			this.overlayDisposables.add(cellViewModel.onDidChangeState((e) => {
				if (e.editStateChanged) {
					if (cellViewModel.getEditState() === CellEditState.Editing) {
						toolbar.style.display = 'none';
					} else {
						toolbar.style.display = 'block';
					}
				}
			}));

			const scopedInstaService = this._register(this.instantiationService.createChild(new ServiceCollection([IContextKeyService, this.notebookEditor.scopedContextKeyService])));
			const toolbarWidget = scopedInstaService.createInstance(MenuWorkbenchToolBar, toolbar, MenuId.ChatEditingEditorHunk, {
				telemetrySource: 'chatEditingNotebookHunk',
				hiddenItemStrategy: HiddenItemStrategy.NoHide,
				toolbarOptions: { primaryGroup: () => true },
				menuOptions: {
					renderShortTitle: true,
					arg: {
						async accept() {
							consoleObservableLogger.debug('>>> Entering accept()');
							accessibilitySignalService.playSignal(AccessibilitySignal.editsKept, { allowManyInParallel: true });
							removeOverlay();
							toolbarWidget.dispose();
							for (const singleChange of change.diff.get().changes) {
								await change.keep(singleChange);
							}
							consoleObservableLogger.debug('<<< Exiting accept()');
							return true;
						},
						async reject() {
							consoleObservableLogger.debug('>>> Entering reject()');
							accessibilitySignalService.playSignal(AccessibilitySignal.editsUndone, { allowManyInParallel: true });
							removeOverlay();
							toolbarWidget.dispose();
							for (const singleChange of change.diff.get().changes) {
								await change.undo(singleChange);
							}
							consoleObservableLogger.debug('<<< Exiting reject()');
							return true;
						}
					} satisfies IModifiedFileEntryChangeHunk,
				},
				actionViewItemProvider: (action, options) => {
					if (!action.class) {
						return new class extends ActionViewItem {
							constructor() {
								super(undefined, action, { ...options, keybindingNotRenderedWithLabel: true /* hide keybinding for actions without icon */, icon: false, label: true });
								consoleObservableLogger.debug('>>> Entering constructor()');
							}
						};
					}
					return undefined;
				}
			});

			this.overlayDisposables.add(toolbarWidget);
		}
		consoleObservableLogger.debug(`<<< Exiting createMarkdownPreviewToolbars(changes=${changes})`);
	}

	private getCellViewModel(change: ICellDiffInfo) {
		consoleObservableLogger.debug(`>>> Entering getCellViewModel(change=${change})`);
		if (change.type === 'delete' || change.modifiedCellIndex === undefined) {
			return undefined;
		}
		const cell = this.notebookModel.cells[change.modifiedCellIndex];
		const cellViewModel = this.notebookEditor.getViewModel()?.viewCells.find(c => c.handle === cell.handle);
		consoleObservableLogger.debug(`getCellViewModel(change=${change}): cellViewModel → ${cellViewModel}`);
		return cellViewModel;
	}

	override dispose(): void {
		super.dispose();
		if (this._timeout !== undefined) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			clearTimeout(this._timeout);
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	}

}
