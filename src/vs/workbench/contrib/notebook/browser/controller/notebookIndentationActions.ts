/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
import { IBulkEditService, ResourceTextEdit } from '../../../../../editor/browser/services/bulkEditService.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { INotebookEditorService } from '../services/notebookEditorService.js';
import { NotebookSetting } from '../../common/notebookCommon.js';
import { isNotebookEditorInput } from '../../common/notebookEditorInput.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';

export class NotebookIndentUsingTabs extends Action2 {
	public static readonly ID = 'notebook.action.indentUsingTabs';

	constructor() {
		super({
			id: NotebookIndentUsingTabs.ID,
			title: nls.localize('indentUsingTabs', "Indent Using Tabs"),
			precondition: undefined,
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
		changeNotebookIndentation(accessor, false, false);
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
	}
}

export class NotebookIndentUsingSpaces extends Action2 {
	public static readonly ID = 'notebook.action.indentUsingSpaces';

	constructor() {
		super({
			id: NotebookIndentUsingSpaces.ID,
			title: nls.localize('indentUsingSpaces', "Indent Using Spaces"),
			precondition: undefined,
		});
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		changeNotebookIndentation(accessor, true, false);
	}
}

export class NotebookChangeTabDisplaySize extends Action2 {
	public static readonly ID = 'notebook.action.changeTabDisplaySize';

	constructor() {
		super({
			id: NotebookChangeTabDisplaySize.ID,
			title: nls.localize('changeTabDisplaySize', "Change Tab Display Size"),
			precondition: undefined,
		});
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		changeNotebookIndentation(accessor, true, true);
	}
}

export class NotebookIndentationToSpacesAction extends Action2 {
	public static readonly ID = 'notebook.action.convertIndentationToSpaces';

	constructor() {
		super({
			id: NotebookIndentationToSpacesAction.ID,
			title: nls.localize('convertIndentationToSpaces', "Convert Indentation to Spaces"),
			precondition: undefined,
		});
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		convertNotebookIndentation(accessor, true);
	}
}

export class NotebookIndentationToTabsAction extends Action2 {
	public static readonly ID = 'notebook.action.convertIndentationToTabs';

	constructor() {
		super({
			id: NotebookIndentationToTabsAction.ID,
			title: nls.localize('convertIndentationToTabs', "Convert Indentation to Tabs"),
			precondition: undefined,
		});
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		convertNotebookIndentation(accessor, false);
	}
}

function changeNotebookIndentation(accessor: ServicesAccessor, insertSpaces: boolean, displaySizeOnly: boolean) {
	consoleObservableLogger.debug(`>>> Entering changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly})`);
	const editorService = accessor.get(IEditorService);
	const configurationService = accessor.get(IConfigurationService);
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): editorService → ${editorService}`);
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): configurationService → ${configurationService}`);
	const notebookEditorService = accessor.get(INotebookEditorService);
	const quickInputService = accessor.get(IQuickInputService);
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): notebookEditorService → ${notebookEditorService}`);
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): quickInputService → ${quickInputService}`);

	// keep this check here to pop on non-notebook actions
	const activeInput = editorService.activeEditorPane?.input;
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): activeInput → ${activeInput}`);
	const isNotebook = isNotebookEditorInput(activeInput);
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): isNotebook → ${isNotebook}`);
	if (!isNotebook) {
		return;
	}

	// get notebook editor to access all codeEditors
	const notebookEditor = notebookEditorService.retrieveExistingWidgetFromURI(activeInput.resource)?.value;
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): notebookEditor → ${notebookEditor}`);
	if (!notebookEditor) {
		return;
	}

	const picks = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
		id: n.toString(),
		label: n.toString(),
	}));

	// store the initial values of the configuration
	const initialConfig = configurationService.getValue(NotebookSetting.cellEditorOptionsCustomizations) as Record<string, unknown>;
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): initialConfig → ${initialConfig}`);
	const initialInsertSpaces = initialConfig['editor.insertSpaces'];
	consoleObservableLogger.debug(`changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly}): initialInsertSpaces → ${initialInsertSpaces}`);
	// remove the initial values from the configuration
	delete initialConfig['editor.indentSize'];
	delete initialConfig['editor.tabSize'];
	delete initialConfig['editor.insertSpaces'];

	setTimeout(() => {
		quickInputService.pick(picks, { placeHolder: nls.localize({ key: 'selectTabWidth', comment: ['Tab corresponds to the tab key'] }, "Select Tab Size for Current File") }).then(pick => {
			if (pick) {
				const pickedVal = parseInt(pick.label, 10);
				if (displaySizeOnly) {
					configurationService.updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
						...initialConfig,
						'editor.tabSize': pickedVal,
						'editor.indentSize': pickedVal,
						'editor.insertSpaces': initialInsertSpaces
					});
				} else {
					configurationService.updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
						...initialConfig,
						'editor.tabSize': pickedVal,
						'editor.indentSize': pickedVal,
						'editor.insertSpaces': insertSpaces
					});
				}

			}
		});
	}, 50/* quick input is sensitive to being opened so soon after another */);
	consoleObservableLogger.debug(`<<< Exiting changeNotebookIndentation(accessor=${accessor},insertSpaces=${insertSpaces},displaySizeOnly=${displaySizeOnly})`);
}

function convertNotebookIndentation(accessor: ServicesAccessor, tabsToSpaces: boolean): void {
	const editorService = accessor.get(IEditorService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): editorService → ${editorService}`);
	const configurationService = accessor.get(IConfigurationService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): configurationService → ${configurationService}`);
	const logService = accessor.get(ILogService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): logService → ${logService}`);
	const textModelService = accessor.get(ITextModelService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): textModelService → ${textModelService}`);
	const notebookEditorService = accessor.get(INotebookEditorService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): notebookEditorService → ${notebookEditorService}`);
	const bulkEditService = accessor.get(IBulkEditService);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): bulkEditService → ${bulkEditService}`);

	// keep this check here to pop on non-notebook
	const activeInput = editorService.activeEditorPane?.input;
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): activeInput → ${activeInput}`);
	const isNotebook = isNotebookEditorInput(activeInput);
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): isNotebook → ${isNotebook}`);
	if (!isNotebook) {
		consoleObservableLogger.debug(`>>> Entering convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces})`);
		consoleObservableLogger.error(`Exception in convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces})`);
		return;
	}

	// get notebook editor to access all codeEditors
	const notebookTextModel = notebookEditorService.retrieveExistingWidgetFromURI(activeInput.resource)?.value?.textModel;
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): notebookTextModel → ${notebookTextModel}`);
	if (!notebookTextModel) {
		return;
	}

	const disposable = new DisposableStore();
	consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): disposable → ${disposable}`);
	try {
		Promise.all(notebookTextModel.cells.map(async cell => {
			const ref = await textModelService.createModelReference(cell.uri);
			disposable.add(ref);
			const textEditorModel = ref.object.textEditorModel;

			const modelOpts = cell.textModel?.getOptions();
			consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): modelOpts → ${modelOpts}`);
			if (!modelOpts) {
				return;
			}

			const edits = getIndentationEditOperations(textEditorModel, modelOpts.tabSize, tabsToSpaces);
			consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): edits → ${edits}`);

			bulkEditService.apply(edits, { label: nls.localize('convertIndentation', "Convert Indentation"), code: 'undoredo.convertIndentation', });

		})).then(() => {
			// store the initial values of the configuration
			const initialConfig = configurationService.getValue(NotebookSetting.cellEditorOptionsCustomizations) as Record<string, unknown>;
			consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): initialConfig → ${initialConfig}`);
			const initialIndentSize = initialConfig['editor.indentSize'];
			consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): initialIndentSize → ${initialIndentSize}`);
			const initialTabSize = initialConfig['editor.tabSize'];
			consoleObservableLogger.debug(`convertNotebookIndentation(accessor=${accessor},tabsToSpaces=${tabsToSpaces}): initialTabSize → ${initialTabSize}`);
			// remove the initial values from the configuration
			delete initialConfig['editor.indentSize'];
			delete initialConfig['editor.tabSize'];
			delete initialConfig['editor.insertSpaces'];

			configurationService.updateValue(NotebookSetting.cellEditorOptionsCustomizations, {
				...initialConfig,
				'editor.tabSize': initialTabSize,
				'editor.indentSize': initialIndentSize,
				'editor.insertSpaces': tabsToSpaces
			});
			disposable.dispose();
		});
	} catch {
		logService.error('Failed to convert indentation to spaces for notebook cells.');
	}
}

function getIndentationEditOperations(model: ITextModel, tabSize: number, tabsToSpaces: boolean): ResourceTextEdit[] {
	if (model.getLineCount() === 1 && model.getLineMaxColumn(1) === 1) {
		consoleObservableLogger.debug(`>>> Entering getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces})`);
		// Model is empty
		return [];
	}

	let spaces = '';
	consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): spaces → ${spaces}`);
	for (let i = 0; i < tabSize; i++) {
		spaces += ' ';
	}

	const spacesRegExp = new RegExp(spaces, 'gi');
	consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): spacesRegExp → ${spacesRegExp}`);

	const edits: ResourceTextEdit[] = [];
	for (let lineNumber = 1, lineCount = model.getLineCount(); lineNumber <= lineCount; lineNumber++) {
		let lastIndentationColumn = model.getLineFirstNonWhitespaceColumn(lineNumber);
		consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): lastIndentationColumn → ${lastIndentationColumn}`);
		if (lastIndentationColumn === 0) {
			lastIndentationColumn = model.getLineMaxColumn(lineNumber);
		}

		if (lastIndentationColumn === 1) {
			continue;
		}

		const originalIndentationRange = new Range(lineNumber, 1, lineNumber, lastIndentationColumn);
		consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): originalIndentationRange → ${originalIndentationRange}`);
		const originalIndentation = model.getValueInRange(originalIndentationRange);
		const newIndentation = (
			tabsToSpaces
				? originalIndentation.replace(/\t/ig, spaces)
				: originalIndentation.replace(spacesRegExp, '\t')
		);
		edits.push(new ResourceTextEdit(model.uri, { range: originalIndentationRange, text: newIndentation }));
		consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): originalIndentation → ${originalIndentation}`);
	}
	consoleObservableLogger.debug(`getIndentationEditOperations(model=${model},tabSize=${tabSize},tabsToSpaces=${tabsToSpaces}): lineNumber → ${lineNumber}`);
	return edits;
}

registerAction2(NotebookIndentUsingSpaces);
registerAction2(NotebookIndentUsingTabs);
registerAction2(NotebookChangeTabDisplaySize);
registerAction2(NotebookIndentationToSpacesAction);
registerAction2(NotebookIndentationToTabsAction);
