/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/singleeditortabscontrol.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { EditorInput } from '../../../common/editor/editorInput.js';
import { EditorTabsControl } from './editorTabsControl.js';
import { Dimension } from '../../../../base/browser/dom.js';
import { IEditorTitleControlDimensions } from './editorTitleControl.js';
import { IToolbarActions } from '../../../common/editor.js';

export class NoEditorTabsControl extends EditorTabsControl {
	private activeEditor: EditorInput | null = null;

	protected prepareEditorActions(editorActions: IToolbarActions): IToolbarActions {
		consoleObservableLogger.debug(`>>> Entering prepareEditorActions(editorActions=${editorActions})`);
		consoleObservableLogger.debug(`<<< Exiting prepareEditorActions(editorActions=${editorActions})`);
		return {
			primary: [],
			secondary: []
		};
	}

	protected override prepareEditorLayoutActions(): IToolbarActions {
		consoleObservableLogger.debug('>>> Entering prepareEditorLayoutActions()');
		consoleObservableLogger.debug('<<< Exiting prepareEditorLayoutActions()');
		return {
			primary: [],
			secondary: []
		};
	}

	openEditor(editor: EditorInput): boolean {
		consoleObservableLogger.debug(`>>> Entering openEditor(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting openEditor(editor=${editor})`);
		return this.handleOpenedEditors();
	}

	openEditors(editors: EditorInput[]): boolean {
		consoleObservableLogger.debug(`>>> Entering openEditors(editors=${editors})`);
		consoleObservableLogger.debug(`<<< Exiting openEditors(editors=${editors})`);
		return this.handleOpenedEditors();
	}

	private handleOpenedEditors(): boolean {
		consoleObservableLogger.debug('>>> Entering handleOpenedEditors()');
		const didChange = this.activeEditorChanged();
		consoleObservableLogger.debug(`handleOpenedEditors(): didChange → ${didChange}`);
		this.activeEditor = this.tabsModel.activeEditor;
		consoleObservableLogger.debug(`handleOpenedEditors(): this.activeEditor → ${this.activeEditor}`);
		return didChange;
	}

	private activeEditorChanged(): boolean {
		if (
			!this.activeEditor && this.tabsModel.activeEditor || 				// active editor changed from null => editor
			this.activeEditor && !this.tabsModel.activeEditor || 				// active editor changed from editor => null
			(!this.activeEditor || !this.tabsModel.isActive(this.activeEditor))	// active editor changed from editorA => editorB
		) {
			consoleObservableLogger.debug('>>> Entering activeEditorChanged()');
		consoleObservableLogger.debug('<<< Exiting activeEditorChanged()');
			return true;
		}
		return false;
	}

	beforeCloseEditor(editor: EditorInput): void { }

	closeEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering closeEditor(editor=${editor})`);
		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditor(editor=${editor})`);
	}

	closeEditors(editors: EditorInput[]): void {
		consoleObservableLogger.debug(`>>> Entering closeEditors(editors=${editors})`);
		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditors(editors=${editors})`);
	}

	private handleClosedEditors(): void {
		consoleObservableLogger.debug('>>> Entering handleClosedEditors()');
		consoleObservableLogger.debug(`handleClosedEditors(): this.activeEditor → ${this.activeEditor}`);
		this.activeEditor = this.tabsModel.activeEditor;
	}

	moveEditor(editor: EditorInput, fromIndex: number, targetIndex: number): void { }

	pinEditor(editor: EditorInput): void { }

	stickEditor(editor: EditorInput): void { }

	unstickEditor(editor: EditorInput): void { }

	setActive(isActive: boolean): void { }

	updateEditorSelections(): void { }

	updateEditorLabel(editor: EditorInput): void { }

	updateEditorCapabilities(editor: EditorInput): void { }

	updateEditorDirty(editor: EditorInput): void { }

	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return 0;
	}

	layout(dimensions: IEditorTitleControlDimensions): Dimension {
		consoleObservableLogger.debug(`>>> Entering layout(dimensions=${dimensions})`);
		consoleObservableLogger.debug(`<<< Exiting layout(dimensions=${dimensions})`);
		return new Dimension(dimensions.container.width, this.getHeight());
	}
}
