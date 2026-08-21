consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../../base/common/event.js';
import { URI } from '../../../../../../base/common/uri.js';
import { IEditorOptions } from '../../../../../../editor/common/config/editorOptions.js';
import { localize, localize2 } from '../../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../../../platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '../../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../../../../platform/registry/common/platform.js';
import { ActiveEditorContext } from '../../../../../common/contextkeys.js';
import { INotebookCellToolbarActionContext, INotebookCommandContext, NotebookMultiCellAction, NOTEBOOK_ACTIONS_CATEGORY } from '../../controller/coreActions.js';
import { IBaseCellEditorOptions, ICellViewModel } from '../../notebookBrowser.js';
import { NOTEBOOK_CELL_LINE_NUMBERS, NOTEBOOK_EDITOR_FOCUSED } from '../../../common/notebookContextKeys.js';
import { CellContentPart } from '../cellPart.js';
import { NotebookCellInternalMetadata, NOTEBOOK_EDITOR_ID } from '../../../common/notebookCommon.js';
import { NotebookOptions } from '../../notebookOptions.js';
import { CellViewModelStateChangeEvent } from '../../notebookViewEvents.js';
import { ITextModelUpdateOptions } from '../../../../../../editor/common/model.js';

//todo@Yoyokrazy implenets is needed or not?
export class CellEditorOptions extends CellContentPart implements ITextModelUpdateOptions {
	private _lineNumbers: 'on' | 'off' | 'inherit' = 'inherit';
	private _tabSize?: number;
	private _indentSize?: number | 'tabSize';
	private _insertSpaces?: boolean;

	set tabSize(value: number | undefined) {
		consoleObservableLogger.debug(`>>> Entering tabSize(value=${value})`);
		consoleObservableLogger.debug('>>> Entering tabSize()');
		if (this._tabSize !== value) {
			this._tabSize = value;
			this._onDidChange.fire();
			consoleObservableLogger.debug(`<<< Exiting tabSize(value=${value})`);
		}
		consoleObservableLogger.debug('<<< Exiting tabSize()');
	}

	get tabSize() {
		return this._tabSize;
	}

	set indentSize(value: number | 'tabSize' | undefined) {
		consoleObservableLogger.debug(`>>> Entering indentSize(value=${value})`);
		consoleObservableLogger.debug('>>> Entering indentSize()');
		if (this._indentSize !== value) {
			this._indentSize = value;
			this._onDidChange.fire();
			consoleObservableLogger.debug(`<<< Exiting indentSize(value=${value})`);
		}
		consoleObservableLogger.debug('<<< Exiting indentSize()');
	}

	get indentSize() {
		return this._indentSize;
	}

	set insertSpaces(value: boolean | undefined) {
		consoleObservableLogger.debug(`>>> Entering insertSpaces(value=${value})`);
		consoleObservableLogger.debug('>>> Entering insertSpaces()');
		if (this._insertSpaces !== value) {
			this._insertSpaces = value;
			this._onDidChange.fire();
			consoleObservableLogger.debug(`<<< Exiting insertSpaces(value=${value})`);
		}
		consoleObservableLogger.debug('<<< Exiting insertSpaces()');
	}

	get insertSpaces() {
		return this._insertSpaces;
	}

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;
	private _value: IEditorOptions;

	constructor(
		private readonly base: IBaseCellEditorOptions,
		readonly notebookOptions: NotebookOptions,
		readonly configurationService: IConfigurationService) {
		super();

		this._register(base.onDidChange(() => {
			this._recomputeOptions();
		}));

		this._value = this._computeEditorOptions();
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override updateState(element: ICellViewModel, e: CellViewModelStateChangeEvent) {
		if (e.cellLineNumberChanged) {
			this.setLineNumbers(element.lineNumbers);
		}
	}

	private _recomputeOptions(): void {
		consoleObservableLogger.debug('>>> Entering _recomputeOptions()');
		this._value = this._computeEditorOptions();
		this._onDidChange.fire();
		consoleObservableLogger.debug('<<< Exiting _recomputeOptions()');
	}

	private _computeEditorOptions() {
		consoleObservableLogger.debug('>>> Entering _computeEditorOptions()');
		const value = this.base.value; // base IEditorOptions

		// TODO @Yoyokrazy find a different way to get the editor overrides, this is not the right way
		const cellEditorOverridesRaw = this.notebookOptions.getDisplayOptions().editorOptionsCustomizations;
		consoleObservableLogger.debug(`_computeEditorOptions(): cellEditorOverridesRaw → ${cellEditorOverridesRaw}`);
		const indentSize = cellEditorOverridesRaw?.['editor.indentSize'];
		if (indentSize !== undefined) {
			this.indentSize = indentSize;
		}
		const insertSpaces = cellEditorOverridesRaw?.['editor.insertSpaces'];
		consoleObservableLogger.debug(`_computeEditorOptions(): this.indentSize → ${this.indentSize}`);
		if (insertSpaces !== undefined) {
			this.insertSpaces = insertSpaces;
		}
		const tabSize = cellEditorOverridesRaw?.['editor.tabSize'];
		consoleObservableLogger.debug(`_computeEditorOptions(): this.insertSpaces → ${this.insertSpaces}`);
		if (tabSize !== undefined) {
			this.tabSize = tabSize;
		}

		consoleObservableLogger.debug(`_computeEditorOptions(): this.tabSize → ${this.tabSize}`);
		let cellRenderLineNumber = value.lineNumbers;

		switch (this._lineNumbers) {
			case 'inherit':
				// inherit from the notebook setting
				if (this.configurationService.getValue<'on' | 'off'>('notebook.lineNumbers') === 'on') {
					consoleObservableLogger.debug(`_computeEditorOptions(): cellRenderLineNumber → ${cellRenderLineNumber}`);
					if (value.lineNumbers === 'off') {
						cellRenderLineNumber = 'on';
					} // otherwise just use the editor setting
				} else {
					cellRenderLineNumber = 'off';
				}
				break;
			case 'on':
				// should turn on, ignore the editor line numbers off options
				if (value.lineNumbers === 'off') {
					cellRenderLineNumber = 'on';
				} // otherwise just use the editor setting
				break;
			case 'off':
				cellRenderLineNumber = 'off';
				break;
		}

		const overrides: Partial<IEditorOptions> = {};
		if (value.lineNumbers !== cellRenderLineNumber) {
			overrides.lineNumbers = cellRenderLineNumber;
			consoleObservableLogger.debug(`_computeEditorOptions(): overrides.lineNumbers → ${overrides.lineNumbers}`);
		}

		if (this.notebookOptions.getLayoutConfiguration().disableRulers) {
			overrides.rulers = [];
			consoleObservableLogger.debug(`_computeEditorOptions(): overrides.rulers → ${overrides.rulers}`);
		}

		consoleObservableLogger.debug('<<< Exiting _computeEditorOptions()');
		return {
			...value,
			...overrides,
		};
	}

	getUpdatedValue(internalMetadata: NotebookCellInternalMetadata, cellUri: URI): IEditorOptions {
		consoleObservableLogger.debug(`>>> Entering getUpdatedValue(internalMetadata=${internalMetadata},cellUri=${cellUri})`);
		const options = this.getValue(internalMetadata, cellUri);
		consoleObservableLogger.debug(`getUpdatedValue(internalMetadata=${internalMetadata},cellUri=${cellUri}): options → ${options}`);
		delete options.hover; // This is toggled by a debug editor contribution

		consoleObservableLogger.debug(`<<< Exiting getUpdatedValue(internalMetadata=${internalMetadata},cellUri=${cellUri})`);
		return options;
	}

	getValue(internalMetadata: NotebookCellInternalMetadata, cellUri: URI): IEditorOptions {
		consoleObservableLogger.debug(`>>> Entering getValue(internalMetadata=${internalMetadata},cellUri=${cellUri})`);
		consoleObservableLogger.debug(`<<< Exiting getValue(internalMetadata=${internalMetadata},cellUri=${cellUri})`);
		return {
			...this._value,
			...{
				padding: this.notebookOptions.computeEditorPadding(internalMetadata, cellUri)
			}
		};
	}

	getDefaultValue(): IEditorOptions {
		consoleObservableLogger.debug('>>> Entering getDefaultValue()');
		consoleObservableLogger.debug('<<< Exiting getDefaultValue()');
		return {
			...this._value,
			...{
				padding: { top: 12, bottom: 12 }
			}
		};
	}

	setLineNumbers(lineNumbers: 'on' | 'off' | 'inherit'): void {
		consoleObservableLogger.debug(`>>> Entering setLineNumbers(lineNumbers=${lineNumbers})`);
		this._lineNumbers = lineNumbers;
		this._recomputeOptions();
		consoleObservableLogger.debug(`<<< Exiting setLineNumbers(lineNumbers=${lineNumbers})`);
	}
}

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'notebook',
	order: 100,
	type: 'object',
	'properties': {
		'notebook.lineNumbers': {
			type: 'string',
			enum: ['off', 'on'],
			default: 'off',
			markdownDescription: localize('notebook.lineNumbers', "Controls the display of line numbers in the cell editor.")
		}
	}
});

registerAction2(class ToggleLineNumberAction extends Action2 {
	constructor() {
		super({
			id: 'notebook.toggleLineNumbers',
			title: localize2('notebook.toggleLineNumbers', 'Toggle Notebook Line Numbers'),
			shortTitle: localize2('notebook.toggleLineNumbers.short', 'Line Numbers'),
			precondition: NOTEBOOK_EDITOR_FOCUSED,
			menu: [
				{
					id: MenuId.NotebookToolbar,
					group: 'notebookLayout',
					order: 2,
					when: ContextKeyExpr.equals('config.notebook.globalToolbar', true)
				}],
			category: NOTEBOOK_ACTIONS_CATEGORY,
			f1: true,
			toggled: {
				condition: ContextKeyExpr.notEquals('config.notebook.lineNumbers', 'off'),
				title: localize('notebook.showLineNumbers', "Line Numbers"),
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const configurationService = accessor.get(IConfigurationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): configurationService → ${configurationService}`);
		const renderLiNumbers = configurationService.getValue<'on' | 'off'>('notebook.lineNumbers') === 'on';
		consoleObservableLogger.debug(`run(accessor=${accessor}): renderLiNumbers → ${renderLiNumbers}`);

		if (renderLiNumbers) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			configurationService.updateValue('notebook.lineNumbers', 'off');
		} else {
			configurationService.updateValue('notebook.lineNumbers', 'on');
		}
	}
});

registerAction2(class ToggleActiveLineNumberAction extends NotebookMultiCellAction {
	constructor() {
		super({
			id: 'notebook.cell.toggleLineNumbers',
			title: localize('notebook.cell.toggleLineNumbers.title', "Show Cell Line Numbers"),
			precondition: ActiveEditorContext.isEqualTo(NOTEBOOK_EDITOR_ID),
			menu: [{
				id: MenuId.NotebookCellTitle,
				group: 'View',
				order: 1
			}],
			toggled: ContextKeyExpr.or(
				NOTEBOOK_CELL_LINE_NUMBERS.isEqualTo('on'),
				ContextKeyExpr.and(NOTEBOOK_CELL_LINE_NUMBERS.isEqualTo('inherit'), ContextKeyExpr.equals('config.notebook.lineNumbers', 'on'))
			)
		});
	}

	async runWithContext(accessor: ServicesAccessor, context: INotebookCommandContext | INotebookCellToolbarActionContext): Promise<void> {
		if (context.ui) {
			consoleObservableLogger.debug(`>>> Entering runWithContext(accessor=${accessor},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting runWithContext(accessor=${accessor},context=${context})`);
			this.updateCell(accessor.get(IConfigurationService), context.cell);
		} else {
			const configurationService = accessor.get(IConfigurationService);
			consoleObservableLogger.debug(`runWithContext(accessor=${accessor},context=${context}): configurationService → ${configurationService}`);
			context.selectedCells.forEach(cell => {
				this.updateCell(configurationService, cell);
			});
		}
	}

	private updateCell(configurationService: IConfigurationService, cell: ICellViewModel) {
		consoleObservableLogger.debug(`>>> Entering updateCell(configurationService=${configurationService},cell=${cell})`);
		const renderLineNumbers = configurationService.getValue<'on' | 'off'>('notebook.lineNumbers') === 'on';
		const cellLineNumbers = cell.lineNumbers;
		consoleObservableLogger.debug(`updateCell(configurationService=${configurationService},cell=${cell}): renderLineNumbers → ${renderLineNumbers}`);
		// 'on', 'inherit' 	-> 'on'
		// 'on', 'off'		-> 'off'
		// 'on', 'on'		-> 'on'
		// 'off', 'inherit'	-> 'off'
		// 'off', 'off'		-> 'off'
		// 'off', 'on'		-> 'on'
		const currentLineNumberIsOn = cellLineNumbers === 'on' || (cellLineNumbers === 'inherit' && renderLineNumbers);
		consoleObservableLogger.debug(`updateCell(configurationService=${configurationService},cell=${cell}): currentLineNumberIsOn → ${currentLineNumberIsOn}`);

		if (currentLineNumberIsOn) {
			cell.lineNumbers = 'off';
		} else {
			cell.lineNumbers = 'on';
		consoleObservableLogger.debug(`<<< Exiting updateCell(configurationService=${configurationService},cell=${cell})`);
		}

	}
});
