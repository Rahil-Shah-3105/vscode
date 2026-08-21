/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../../base/common/network.js';
import { ILanguageFeaturesService } from '../../../../../../editor/common/services/languageFeatures.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../../platform/log/common/log.js';
import { IWorkbenchContribution, WorkbenchPhase, registerWorkbenchContribution2 } from '../../../../../common/contributions.js';
import { CENTER_ACTIVE_CELL } from '../navigation/arrow.js';
import { SELECT_KERNEL_ID } from '../../controller/coreActions.js';
import { SELECT_NOTEBOOK_INDENTATION_ID } from '../../controller/editActions.js';
import { INotebookEditor, getNotebookEditorFromEditorPane } from '../../notebookBrowser.js';
import { NotebookTextModel } from '../../../common/model/notebookTextModel.js';
import { NotebookCellsChangeType } from '../../../common/notebookCommon.js';
import { INotebookKernel, INotebookKernelService } from '../../../common/notebookKernelService.js';
import { IEditorService } from '../../../../../services/editor/common/editorService.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../../../services/statusbar/browser/statusbar.js';
import { IEditorGroupsService, IEditorPart } from '../../../../../services/editor/common/editorGroupsService.js';
import { Event } from '../../../../../../base/common/event.js';

class ImplictKernelSelector implements IDisposable {

	readonly dispose: () => void;

	constructor(
		notebook: NotebookTextModel,
		suggested: INotebookKernel,
		@INotebookKernelService notebookKernelService: INotebookKernelService,
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@ILogService logService: ILogService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(notebook=${notebook},suggested=${suggested},notebookKernelService=${notebookKernelService},languageFeaturesService=${languageFeaturesService},logService=${logService})`);
		const disposables = new DisposableStore();
		this.dispose = disposables.dispose.bind(disposables);
		consoleObservableLogger.debug(`constructor(notebook=${notebook},suggested=${suggested},notebookKernelService=${notebookKernelService},languageFeaturesService=${languageFeaturesService},logService=${logService}): disposables → ${disposables}`);

		const selectKernel = () => {
			consoleObservableLogger.debug('>>> Entering selectKernel()');
			disposables.clear();
			notebookKernelService.selectKernelForNotebook(suggested, notebook);
			consoleObservableLogger.debug('<<< Exiting selectKernel()');
		};

		// IMPLICITLY select a suggested kernel when the notebook has been changed
		// e.g change cell source, move cells, etc
		disposables.add(notebook.onDidChangeContent(e => {
			for (const event of e.rawEvents) {
				switch (event.kind) {
					case NotebookCellsChangeType.ChangeCellContent:
					case NotebookCellsChangeType.ModelChange:
					case NotebookCellsChangeType.Move:
					case NotebookCellsChangeType.ChangeCellLanguage:
						logService.trace('IMPLICIT kernel selection because of change event', event.kind);
						selectKernel();
						break;
				}
			}
		}));


		// IMPLICITLY select a suggested kernel when users start to hover. This should
		// be a strong enough hint that the user wants to interact with the notebook. Maybe
		// add more triggers like goto-providers or completion-providers
		disposables.add(languageFeaturesService.hoverProvider.register({ scheme: Schemas.vscodeNotebookCell, pattern: notebook.uri.path }, {
			provideHover() {
				consoleObservableLogger.debug('>>> Entering provideHover()');
				logService.trace('IMPLICIT kernel selection because of hover');
				selectKernel();
				consoleObservableLogger.debug('<<< Exiting provideHover()');
				return undefined;
			}
		}));
	}
}

class KernelStatus extends Disposable implements IWorkbenchContribution {

	private readonly _editorDisposables = this._register(new DisposableStore());
	private readonly _kernelInfoElement = this._register(new DisposableStore());

	constructor(
		@IEditorService private readonly _editorService: IEditorService,
		@IStatusbarService private readonly _statusbarService: IStatusbarService,
		@INotebookKernelService private readonly _notebookKernelService: INotebookKernelService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editorService=${_editorService},_statusbarService=${_statusbarService},_notebookKernelService=${_notebookKernelService},_instantiationService=${_instantiationService})`);
		this._register(this._editorService.onDidActiveEditorChange(() => this._updateStatusbar()));
		this._updateStatusbar();
		consoleObservableLogger.debug(`<<< Exiting constructor(_editorService=${_editorService},_statusbarService=${_statusbarService},_notebookKernelService=${_notebookKernelService},_instantiationService=${_instantiationService})`);
	}

	private _updateStatusbar() {
		consoleObservableLogger.debug('>>> Entering _updateStatusbar()');
		this._editorDisposables.clear();

		const activeEditor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
		consoleObservableLogger.debug(`_updateStatusbar(): activeEditor → ${activeEditor}`);
		if (!activeEditor) {
			// not a notebook -> clean-up, done
			this._kernelInfoElement.clear();
			return;
		}

		const updateStatus = () => {
			consoleObservableLogger.debug('>>> Entering updateStatus()');
			if (activeEditor.notebookOptions.getDisplayOptions().globalToolbar) {
				// kernel info rendered in the notebook toolbar already
				this._kernelInfoElement.clear();
				return;
			}

			const notebook = activeEditor.textModel;
			if (notebook) {
				this._showKernelStatus(notebook);
			} else {
				this._kernelInfoElement.clear();
			}
			consoleObservableLogger.debug('<<< Exiting updateStatus()');
		};

		this._editorDisposables.add(this._notebookKernelService.onDidAddKernel(updateStatus));
		this._editorDisposables.add(this._notebookKernelService.onDidChangeSelectedNotebooks(updateStatus));
		this._editorDisposables.add(this._notebookKernelService.onDidChangeNotebookAffinity(updateStatus));
		this._editorDisposables.add(activeEditor.onDidChangeModel(updateStatus));
		this._editorDisposables.add(activeEditor.notebookOptions.onDidChangeOptions(updateStatus));
		updateStatus();
		consoleObservableLogger.debug('<<< Exiting _updateStatusbar()');
	}

	private _showKernelStatus(notebook: NotebookTextModel) {
	consoleObservableLogger.debug(`>>> Entering _showKernelStatus(notebook=${notebook})`);

		this._kernelInfoElement.clear();

		const { selected, suggestions, all } = this._notebookKernelService.getMatchingKernel(notebook);
		const suggested = (suggestions.length === 1 ? suggestions[0] : undefined)
			?? (all.length === 1) ? all[0] : undefined;
		let isSuggested = false;
		consoleObservableLogger.debug(`_showKernelStatus(notebook=${notebook}): suggested → ${suggested}`);
		consoleObservableLogger.debug(`_showKernelStatus(notebook=${notebook}): isSuggested → ${isSuggested}`);

		if (all.length === 0) {
			// no kernel -> no status
			return;

		} else if (selected || suggested) {
			// selected or single kernel
			let kernel = selected;
			consoleObservableLogger.debug(`_showKernelStatus(notebook=${notebook}): kernel → ${kernel}`);

			if (!kernel) {
				// proceed with suggested kernel - show UI and install handler that selects the kernel
				// when non trivial interactions with the notebook happen.
				kernel = suggested!;
				isSuggested = true;
				this._kernelInfoElement.add(this._instantiationService.createInstance(ImplictKernelSelector, notebook, kernel));
			}
			const tooltip = kernel.description ?? kernel.detail ?? kernel.label;
			this._kernelInfoElement.add(this._statusbarService.addEntry(
				{
					name: nls.localize('notebook.info', "Notebook Kernel Info"),
					text: `$(notebook-kernel-select) ${kernel.label}`,
					ariaLabel: kernel.label,
					tooltip: isSuggested ? nls.localize('tooltop', "{0} (suggestion)", tooltip) : tooltip,
					command: SELECT_KERNEL_ID,
				},
				SELECT_KERNEL_ID,
				StatusbarAlignment.RIGHT,
				10
			));

			this._kernelInfoElement.add(kernel.onDidChange(() => this._showKernelStatus(notebook)));


		} else {
			// multiple kernels -> show selection hint
			this._kernelInfoElement.add(this._statusbarService.addEntry(
				{
					name: nls.localize('notebook.select', "Notebook Kernel Selection"),
					text: nls.localize('kernel.select.label', "Select Kernel"),
					ariaLabel: nls.localize('kernel.select.label', "Select Kernel"),
					command: SELECT_KERNEL_ID,
					kind: 'prominent'
				},
				SELECT_KERNEL_ID,
				StatusbarAlignment.RIGHT,
				10
			));
		}
		consoleObservableLogger.debug(`<<< Exiting _showKernelStatus(notebook=${notebook})`);
	}
}

class ActiveCellStatus extends Disposable implements IWorkbenchContribution {

	private readonly _itemDisposables = this._register(new DisposableStore());
	private readonly _accessor = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IEditorService private readonly _editorService: IEditorService,
		@IStatusbarService private readonly _statusbarService: IStatusbarService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editorService=${_editorService},_statusbarService=${_statusbarService})`);
		this._register(this._editorService.onDidActiveEditorChange(() => this._update()));
		this._update();
		consoleObservableLogger.debug(`<<< Exiting constructor(_editorService=${_editorService},_statusbarService=${_statusbarService})`);
	}

	private _update() {
		consoleObservableLogger.debug('>>> Entering _update()');
		this._itemDisposables.clear();
		const activeEditor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
		if (activeEditor) {
			this._itemDisposables.add(activeEditor.onDidChangeSelection(() => this._show(activeEditor)));
			this._itemDisposables.add(activeEditor.onDidChangeActiveCell(() => this._show(activeEditor)));
			this._show(activeEditor);
		} else {
			this._accessor.clear();
			consoleObservableLogger.debug('<<< Exiting _update()');
		}
	}

	private _show(editor: INotebookEditor) {
		consoleObservableLogger.debug(`>>> Entering _show(editor=${editor})`);
		if (!editor.hasModel()) {
			this._accessor.clear();
			return;
		}

		const newText = this._getSelectionsText(editor);
		if (!newText) {
			this._accessor.clear();
			return;
		}

		const entry: IStatusbarEntry = {
			name: nls.localize('notebook.activeCellStatusName', "Notebook Editor Selections"),
			text: newText,
			ariaLabel: newText,
			command: CENTER_ACTIVE_CELL
		};
		if (!this._accessor.value) {
			this._accessor.value = this._statusbarService.addEntry(
				entry,
				'notebook.activeCellStatus',
				StatusbarAlignment.RIGHT,
				100
			);
		} else {
			this._accessor.value.update(entry);
		}
	}

	private _getSelectionsText(editor: INotebookEditor): string | undefined {
		if (!editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering _getSelectionsText(editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting _getSelectionsText(editor=${editor})`);
			return undefined;
		}

		const activeCell = editor.getActiveCell();
		consoleObservableLogger.debug(`_getSelectionsText(editor=${editor}): activeCell → ${activeCell}`);
		if (!activeCell) {
			return undefined;
		}

		const idxFocused = editor.getCellIndex(activeCell) + 1;
		consoleObservableLogger.debug(`_getSelectionsText(editor=${editor}): idxFocused → ${idxFocused}`);
		const numSelected = editor.getSelections().reduce((prev, range) => prev + (range.end - range.start), 0);
		consoleObservableLogger.debug(`_getSelectionsText(editor=${editor}): numSelected → ${numSelected}`);
		const totalCells = editor.getLength();
		consoleObservableLogger.debug(`_getSelectionsText(editor=${editor}): totalCells → ${totalCells}`);
		return numSelected > 1 ?
			nls.localize('notebook.multiActiveCellIndicator', "Cell {0} ({1} selected)", idxFocused, numSelected) :
			nls.localize('notebook.singleActiveCellIndicator', "Cell {0} of {1}", idxFocused, totalCells);
	}
}

class NotebookIndentationStatus extends Disposable {

	private readonly _itemDisposables = this._register(new DisposableStore());
	private readonly _accessor = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	static readonly ID = 'selectNotebookIndentation';

	constructor(
		@IEditorService private readonly _editorService: IEditorService,
		@IStatusbarService private readonly _statusbarService: IStatusbarService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editorService=${_editorService},_statusbarService=${_statusbarService},_configurationService=${_configurationService})`);
		this._register(this._editorService.onDidActiveEditorChange(() => this._update()));
		this._register(this._configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('editor') || e.affectsConfiguration('notebook')) {
				this._update();
			}
		}));
		this._update();
		consoleObservableLogger.debug(`<<< Exiting constructor(_editorService=${_editorService},_statusbarService=${_statusbarService},_configurationService=${_configurationService})`);
	}

	private _update() {
		this._itemDisposables.clear();
		const activeEditor = getNotebookEditorFromEditorPane(this._editorService.activeEditorPane);
		consoleObservableLogger.debug(`_update(): activeEditor → ${activeEditor}`);
		if (activeEditor) {
			this._show(activeEditor);
			this._itemDisposables.add(activeEditor.onDidChangeSelection(() => {
				this._accessor.clear();
				this._show(activeEditor);
			}));
		} else {
			this._accessor.clear();
		}
	}

	private _show(editor: INotebookEditor) {
		if (!editor.hasModel()) {
			this._accessor.clear();
			return;
		}

		const cellOptions = editor.getActiveCell()?.textModel?.getOptions();
		consoleObservableLogger.debug(`_show(editor=${editor}): cellOptions → ${cellOptions}`);
		if (!cellOptions) {
			this._accessor.clear();
			return;
		}

		const cellEditorOverridesRaw = editor.notebookOptions.getDisplayOptions().editorOptionsCustomizations;
		consoleObservableLogger.debug(`_show(editor=${editor}): cellEditorOverridesRaw → ${cellEditorOverridesRaw}`);
		const indentSize = cellEditorOverridesRaw?.['editor.indentSize'] ?? cellOptions?.indentSize;
		consoleObservableLogger.debug(`_show(editor=${editor}): indentSize → ${indentSize}`);
		const insertSpaces = cellEditorOverridesRaw?.['editor.insertSpaces'] ?? cellOptions?.insertSpaces;
		consoleObservableLogger.debug(`_show(editor=${editor}): insertSpaces → ${insertSpaces}`);
		const tabSize = cellEditorOverridesRaw?.['editor.tabSize'] ?? cellOptions?.tabSize;
		consoleObservableLogger.debug(`_show(editor=${editor}): tabSize → ${tabSize}`);

		const width = typeof indentSize === 'number' ? indentSize : tabSize;
		consoleObservableLogger.debug(`_show(editor=${editor}): width → ${width}`);

		const message = insertSpaces ? `Spaces: ${width}` : `Tab Size: ${width}`;
		const newText = message;
		consoleObservableLogger.debug(`_show(editor=${editor}): newText → ${newText}`);
		if (!newText) {
			this._accessor.clear();
			return;
		}

		const entry: IStatusbarEntry = {
			name: nls.localize('notebook.indentation', "Notebook Indentation"),
			text: newText,
			ariaLabel: newText,
			tooltip: nls.localize('selectNotebookIndentation', "Select Indentation"),
			command: SELECT_NOTEBOOK_INDENTATION_ID
		};

		if (!this._accessor.value) {
			this._accessor.value = this._statusbarService.addEntry(
				entry,
				'notebook.status.indentation',
				StatusbarAlignment.RIGHT,
				100.4
			);
		} else {
			this._accessor.value.update(entry);
		}
	}
}

class NotebookEditorStatusContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'notebook.contrib.editorStatus';

	constructor(
		@IEditorGroupsService private readonly editorGroupService: IEditorGroupsService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editorGroupService=${editorGroupService})`);

		for (const part of editorGroupService.parts) {
			this.createNotebookStatus(part);
		}

		this._register(editorGroupService.onDidCreateAuxiliaryEditorPart(part => this.createNotebookStatus(part)));
		consoleObservableLogger.debug(`<<< Exiting constructor(editorGroupService=${editorGroupService})`);
	}

	private createNotebookStatus(part: IEditorPart): void {
		consoleObservableLogger.debug(`>>> Entering createNotebookStatus(part=${part})`);
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`createNotebookStatus(part=${part}): disposables → ${disposables}`);
		Event.once(part.onWillDispose)(() => disposables.dispose());

		const scopedInstantiationService = this.editorGroupService.getScopedInstantiationService(part);
		consoleObservableLogger.debug(`createNotebookStatus(part=${part}): scopedInstantiationService → ${scopedInstantiationService}`);
		disposables.add(scopedInstantiationService.createInstance(KernelStatus));
		disposables.add(scopedInstantiationService.createInstance(ActiveCellStatus));
		disposables.add(scopedInstantiationService.createInstance(NotebookIndentationStatus));
		consoleObservableLogger.debug(`<<< Exiting createNotebookStatus(part=${part})`);
	}
}

registerWorkbenchContribution2(NotebookEditorStatusContribution.ID, NotebookEditorStatusContribution, WorkbenchPhase.AfterRestored);
