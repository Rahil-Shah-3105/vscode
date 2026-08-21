/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/editortitlecontrol.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { Dimension, clearNode } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IThemeService, Themable } from '../../../../platform/theme/common/themeService.js';
import { IEditorGroupMenuIds, IEditorGroupsView, IEditorGroupTitleHeight, IEditorGroupView, IEditorPartsView, IInternalEditorOpenOptions } from './editor.js';
import { IEditorTabsControl } from './editorTabsControl.js';
import { MultiEditorTabsControl } from './multiEditorTabsControl.js';
import { SingleEditorTabsControl } from './singleEditorTabsControl.js';
import { IEditorPartOptions } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { MultiRowEditorControl } from './multiRowEditorTabsControl.js';
import { IReadonlyEditorGroupModel } from '../../../common/editor/editorGroupModel.js';
import { NoEditorTabsControl } from './noEditorTabsControl.js';
import { EditorHeaderControl } from './editorHeaderControl.js';

export interface IEditorTitleControlDimensions {

	/**
	 * The size of the parent container the title control is layed out in.
	 */
	readonly container: Dimension;

	/**
	 * The maximum size the title control is allowed to consume based on
	 * other controls that are positioned inside the container.
	 */
	readonly available: Dimension;
}

export class EditorTitleControl extends Themable {

	private editorTabsControl: IEditorTabsControl;
	private readonly editorTabsControlDisposable = this._register(new DisposableStore());

	private headerControl: EditorHeaderControl;
	private readonly headerControlDisposable = this._register(new MutableDisposable<EditorHeaderControl>());

	constructor(
		private readonly parent: HTMLElement,
		private readonly editorPartsView: IEditorPartsView,
		private readonly groupsView: IEditorGroupsView,
		private readonly groupView: IEditorGroupView,
		private readonly model: IReadonlyEditorGroupModel,
		private readonly menuIds: IEditorGroupMenuIds | undefined,
		private readonly showHeader: boolean,
		@IInstantiationService private instantiationService: IInstantiationService,
		@IThemeService themeService: IThemeService
	) {
		super(themeService);

		this.editorTabsControl = this.createEditorTabsControl();
		this.headerControl = this.createHeaderControl();
	}

	private createEditorTabsControl(): IEditorTabsControl {
		let tabsControlType;
		switch (this.groupsView.partOptions.showTabs) {
			case 'none':
				tabsControlType = NoEditorTabsControl;
				break;
			case 'single':
				tabsControlType = SingleEditorTabsControl;
				break;
			case 'multiple':
			default:
				tabsControlType = this.groupsView.partOptions.pinnedTabsOnSeparateRow ? MultiRowEditorControl : MultiEditorTabsControl;
				consoleObservableLogger.debug(`createEditorTabsControl(): tabsControlType → ${tabsControlType}`);
			consoleObservableLogger.debug('<<< Exiting createEditorTabsControl()');
				break;
		}

		const control = this.instantiationService.createInstance(tabsControlType, this.parent, this.editorPartsView, this.groupsView, this.groupView, this.model, this.menuIds, this.showHeader);
		consoleObservableLogger.debug(`createEditorTabsControl(): control → ${control}`);
		return this.editorTabsControlDisposable.add(control);
	}

	private createHeaderControl(): EditorHeaderControl {
		consoleObservableLogger.debug('>>> Entering createHeaderControl()');
		const control = this.instantiationService.createInstance(EditorHeaderControl, this.parent, this.groupView, this.groupsView, this.menuIds, this.showHeader);
		consoleObservableLogger.debug(`createHeaderControl(): control → ${control}`);
		this.headerControlDisposable.value = control;
		consoleObservableLogger.debug('<<< Exiting createHeaderControl()');
		return control;
	}

	openEditor(editor: EditorInput, options?: IInternalEditorOpenOptions): void {
		consoleObservableLogger.debug(`>>> Entering openEditor(editor=${editor},options=${options})`);
		const didChange = this.editorTabsControl.openEditor(editor, options);
		consoleObservableLogger.debug(`openEditor(editor=${editor},options=${options}): didChange → ${didChange}`);

		this.handleOpenedEditors(didChange);
		consoleObservableLogger.debug(`<<< Exiting openEditor(editor=${editor},options=${options})`);
	}

	openEditors(editors: EditorInput[]): void {
		consoleObservableLogger.debug(`>>> Entering openEditors(editors=${editors})`);
		const didChange = this.editorTabsControl.openEditors(editors);
		consoleObservableLogger.debug(`openEditors(editors=${editors}): didChange → ${didChange}`);

		this.handleOpenedEditors(didChange);
		consoleObservableLogger.debug(`<<< Exiting openEditors(editors=${editors})`);
	}

	private handleOpenedEditors(didChange: boolean): void {
		consoleObservableLogger.debug(`>>> Entering handleOpenedEditors(didChange=${didChange})`);
		this.headerControl.handleEditorsChange(didChange);
		consoleObservableLogger.debug(`<<< Exiting handleOpenedEditors(didChange=${didChange})`);
	}

	beforeCloseEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering beforeCloseEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting beforeCloseEditor(editor=${editor})`);
		return this.editorTabsControl.beforeCloseEditor(editor);
	}

	closeEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering closeEditor(editor=${editor})`);
		this.editorTabsControl.closeEditor(editor);

		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditor(editor=${editor})`);
	}

	closeEditors(editors: EditorInput[]): void {
		consoleObservableLogger.debug(`>>> Entering closeEditors(editors=${editors})`);
		this.editorTabsControl.closeEditors(editors);

		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditors(editors=${editors})`);
	}

	private handleClosedEditors(): void {
		if (!this.groupView.activeEditor) {
			consoleObservableLogger.debug('>>> Entering handleClosedEditors()');
			this.headerControl.handleEditorsChange(true);
			consoleObservableLogger.debug('<<< Exiting handleClosedEditors()');
		}
	}

	moveEditor(editor: EditorInput, fromIndex: number, targetIndex: number, stickyStateChange: boolean): void {
		consoleObservableLogger.debug(`>>> Entering moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex},stickyStateChange=${stickyStateChange})`);
		consoleObservableLogger.debug(`<<< Exiting moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex},stickyStateChange=${stickyStateChange})`);
		return this.editorTabsControl.moveEditor(editor, fromIndex, targetIndex, stickyStateChange);
	}

	pinEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering pinEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting pinEditor(editor=${editor})`);
		return this.editorTabsControl.pinEditor(editor);
	}

	stickEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering stickEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting stickEditor(editor=${editor})`);
		return this.editorTabsControl.stickEditor(editor);
	}

	unstickEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering unstickEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting unstickEditor(editor=${editor})`);
		return this.editorTabsControl.unstickEditor(editor);
	}

	setActive(isActive: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setActive(isActive=${isActive})`);
		consoleObservableLogger.debug(`<<< Exiting setActive(isActive=${isActive})`);
		return this.editorTabsControl.setActive(isActive);
	}

	updateEditorSelections(): void {
		consoleObservableLogger.debug('>>> Entering updateEditorSelections()');
		this.editorTabsControl.updateEditorSelections();
		consoleObservableLogger.debug('<<< Exiting updateEditorSelections()');
	}

	updateEditorLabel(editor: EditorInput): void {
		this.editorTabsControl.updateEditorLabel(editor);
		if (this.groupView.activeEditor === editor) {
			consoleObservableLogger.debug(`>>> Entering updateEditorLabel(editor=${editor})`);
			// An active input may change its effective resource without being reopened.
			this.headerControl.handleEditorsChange(true);
			consoleObservableLogger.debug(`<<< Exiting updateEditorLabel(editor=${editor})`);
		}
	}

	updateEditorCapabilities(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorCapabilities(editor=${editor})`);
		this.editorTabsControl.updateEditorCapabilities(editor);
		consoleObservableLogger.debug(`<<< Exiting updateEditorCapabilities(editor=${editor})`);
	}

	updateEditorDirty(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorDirty(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting updateEditorDirty(editor=${editor})`);
		return this.editorTabsControl.updateEditorDirty(editor);
	}

	updateOptions(oldOptions: IEditorPartOptions, newOptions: IEditorPartOptions): void {

		// Update editor tabs control if options changed
		if (
			oldOptions.showTabs !== newOptions.showTabs ||
			(newOptions.showTabs !== 'single' && oldOptions.pinnedTabsOnSeparateRow !== newOptions.pinnedTabsOnSeparateRow)
		) {
			consoleObservableLogger.debug(`>>> Entering updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
			// Clear old
			this.editorTabsControlDisposable.clear();
			this.headerControlDisposable.clear();
			clearNode(this.parent);

			// Create new
			this.editorTabsControl = this.createEditorTabsControl();
			consoleObservableLogger.debug(`<<< Exiting updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
			this.headerControl = this.createHeaderControl();
		}

		// Forward into editor tabs control
		else {
			this.editorTabsControl.updateOptions(oldOptions, newOptions);
		}
	}

	layout(dimensions: IEditorTitleControlDimensions): Dimension {
	consoleObservableLogger.debug(`>>> Entering layout(dimensions=${dimensions})`);

		// Layout tabs control
		this.editorTabsControl.layout(dimensions);

		this.headerControl.layout(dimensions.container.width);

		consoleObservableLogger.debug(`<<< Exiting layout(dimensions=${dimensions})`);
		return new Dimension(dimensions.container.width, this.getHeight().total);
	}

	getHeight(): IEditorGroupTitleHeight {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		const tabsControlHeight = this.editorTabsControl.getHeight();

		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return {
			total: tabsControlHeight + this.headerControl.height,
			offset: tabsControlHeight
		};
	}
}
