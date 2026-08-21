consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { CoreNavigationCommands } from '../../../../editor/browser/coreCommands.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Selection } from '../../../../editor/common/core/selection.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';

export class ToggleColumnSelectionAction extends Action2 {

	static readonly ID = 'editor.action.toggleColumnSelection';

	constructor() {
		super({
			id: ToggleColumnSelectionAction.ID,
			title: {
				...localize2('toggleColumnSelection', "Toggle Column Selection Mode"),
				mnemonicTitle: localize({ key: 'miColumnSelection', comment: ['&& denotes a mnemonic'] }, "Column &&Selection Mode"),
			},
			f1: true,
			toggled: ContextKeyExpr.equals('config.editor.columnSelection', true),
			menu: {
				id: MenuId.MenubarSelectionMenu,
				group: '4_config',
				order: 2
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const configurationService = accessor.get(IConfigurationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configurationService → ${configurationService}`);
		const codeEditorService = accessor.get(ICodeEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): codeEditorService → ${codeEditorService}`);

		const oldValue = configurationService.getValue('editor.columnSelection');
		consoleObservableLogger.debug(`run(accessor=${accessor}): oldValue → ${oldValue}`);
		const codeEditor = this._getCodeEditor(codeEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): codeEditor → ${codeEditor}`);
		await configurationService.updateValue('editor.columnSelection', !oldValue);
		const newValue = configurationService.getValue('editor.columnSelection');
		consoleObservableLogger.debug(`run(accessor=${accessor}): newValue → ${newValue}`);
		if (!codeEditor || codeEditor !== this._getCodeEditor(codeEditorService) || oldValue === newValue || !codeEditor.hasModel() || typeof oldValue !== 'boolean' || typeof newValue !== 'boolean') {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return;
		}
		const viewModel = codeEditor._getViewModel();
		consoleObservableLogger.debug(`run(accessor=${accessor}): viewModel → ${viewModel}`);
		if (codeEditor.getOption(EditorOption.columnSelection)) {
			const selection = codeEditor.getSelection();
			consoleObservableLogger.debug(`run(accessor=${accessor}): selection → ${selection}`);
			const modelSelectionStart = new Position(selection.selectionStartLineNumber, selection.selectionStartColumn);
			consoleObservableLogger.debug(`run(accessor=${accessor}): modelSelectionStart → ${modelSelectionStart}`);
			const viewSelectionStart = viewModel.coordinatesConverter.convertModelPositionToViewPosition(modelSelectionStart);
			consoleObservableLogger.debug(`run(accessor=${accessor}): viewSelectionStart → ${viewSelectionStart}`);
			const modelPosition = new Position(selection.positionLineNumber, selection.positionColumn);
			consoleObservableLogger.debug(`run(accessor=${accessor}): modelPosition → ${modelPosition}`);
			const viewPosition = viewModel.coordinatesConverter.convertModelPositionToViewPosition(modelPosition);

			CoreNavigationCommands.MoveTo.runCoreEditorCommand(viewModel, {
				position: modelSelectionStart,
				viewPosition: viewSelectionStart
			});
			const visibleColumn = viewModel.cursorConfig.visibleColumnFromColumn(viewModel, viewPosition);
			CoreNavigationCommands.ColumnSelect.runCoreEditorCommand(viewModel, {
				position: modelPosition,
				viewPosition: viewPosition,
				doColumnSelect: true,
				mouseColumn: visibleColumn + 1
			});
		} else {
			consoleObservableLogger.debug(`run(accessor=${accessor}): viewPosition → ${viewPosition}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): visibleColumn → ${visibleColumn}`);
			const columnSelectData = viewModel.getCursorColumnSelectData();
			const fromViewColumn = viewModel.cursorConfig.columnFromVisibleColumn(viewModel, columnSelectData.fromViewLineNumber, columnSelectData.fromViewVisualColumn);
			consoleObservableLogger.debug(`run(accessor=${accessor}): columnSelectData → ${columnSelectData}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): fromViewColumn → ${fromViewColumn}`);
			const fromPosition = viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(columnSelectData.fromViewLineNumber, fromViewColumn));
			const toViewColumn = viewModel.cursorConfig.columnFromVisibleColumn(viewModel, columnSelectData.toViewLineNumber, columnSelectData.toViewVisualColumn);
			consoleObservableLogger.debug(`run(accessor=${accessor}): fromPosition → ${fromPosition}`);
			consoleObservableLogger.debug(`run(accessor=${accessor}): toViewColumn → ${toViewColumn}`);
			const toPosition = viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(columnSelectData.toViewLineNumber, toViewColumn));

			consoleObservableLogger.debug(`run(accessor=${accessor}): toPosition → ${toPosition}`);
			codeEditor.setSelection(new Selection(fromPosition.lineNumber, fromPosition.column, toPosition.lineNumber, toPosition.column));
		}
	}

	private _getCodeEditor(codeEditorService: ICodeEditorService): ICodeEditor | null {
		const codeEditor = codeEditorService.getFocusedCodeEditor();
		consoleObservableLogger.debug(`_getCodeEditor(codeEditorService=${codeEditorService}): codeEditor → ${codeEditor}`);
		if (codeEditor) {
			consoleObservableLogger.debug(`>>> Entering _getCodeEditor(codeEditorService=${codeEditorService})`);
		consoleObservableLogger.debug(`<<< Exiting _getCodeEditor(codeEditorService=${codeEditorService})`);
			return codeEditor;
		}
		return codeEditorService.getActiveCodeEditor();
	}
}

registerAction2(ToggleColumnSelectionAction);
